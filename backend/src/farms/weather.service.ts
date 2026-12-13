
import { Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EntityManager } from 'typeorm';
import { ApplicationDatabase } from '../database/database.module.js';
import type { Identity } from '../auth/identity.js';
import { FarmAccess } from './farm-access.js';
import { WeatherCache } from './weather-cache.js';
import type { Location, Snapshot } from './weather-cache.js';
import { defaultThresholds, eventLabels, risks, weatherEpoch } from './weather-model.js';
import type { Point, Thresholds } from './weather-model.js';

type Site = {farmId:string;farmName:string;district?:string;province?:string;fieldId?:string;fieldName?:string;latitude?:number;longitude?:number};
type Activity = {id:string;kind:string;farmId:string;fieldId:string;fieldName:string;startsAt:Date|string;endsAt:Date|string;latitude:number;longitude:number};
const point = 'extensions.ST_PointOnSurface(agripak.occupancy_geometry(f.boundary_geojson))';
const coordinates = `extensions.ST_Y(${point}) AS latitude,extensions.ST_X(${point}) AS longitude`;
const activityQuery = `SELECT a.id,a.kind,a.farm_id AS "farmId",a.field_id AS "fieldId",f.name AS "fieldName",
  a.starts_at AS "startsAt",a.ends_at AS "endsAt",${coordinates}
  FROM agripak.activities a JOIN agripak.fields f ON (f.farm_id,f.id)=(a.farm_id,a.field_id)
  WHERE a.status IN ('planned','in_progress') AND a.kind IN ('irrigation','pesticide','fertilizer','planting','harvest')
  AND a.ends_at>=now() AND a.starts_at<now()+interval '72 hours' AND f.boundary_geojson IS NOT NULL`;
function key(latitude:number,longitude:number) { return latitude.toFixed(5)+','+longitude.toFixed(5); }

@Injectable()
export class WeatherService implements OnModuleInit,OnModuleDestroy {
  private timer?:ReturnType<typeof setInterval>;
  private offset=0;
  private checking=false;
  private readonly logger=new Logger(WeatherService.name);
  private readonly thresholds:Thresholds;

  constructor(private readonly database:ApplicationDatabase,private readonly access:FarmAccess,private readonly cache:WeatherCache,
    private readonly config:ConfigService) {
    this.thresholds={...defaultThresholds};
    for (const name of Object.keys(this.thresholds) as (keyof Thresholds)[]) {
      const raw=this.config.get<string>('WEATHER_'+name.toUpperCase()+'_THRESHOLD');
      if (raw?.trim() && Number.isFinite(Number(raw))) this.thresholds[name]=Number(raw);
    }
  }

  onModuleInit() {
    if (this.config.get<string>('WEATHER_BACKGROUND')==='false') return;
    this.timer=setInterval(()=>void this.check(),30*60000);
    this.timer.unref();
  }
  onModuleDestroy() { if(this.timer) clearInterval(this.timer); }

  async load(user:Identity,farm:string,field?:string,manual=false,notify=true) {
    const {site,activities}=await this.database.run(async db=>{
      const role=await this.access.require(db,farm,user.id,'readFields');
      const fields=await this.access.fieldScope(db,farm,user.id,role);
      const [record]=await db.query('SELECT id AS "farmId",name AS "farmName",district,province FROM agripak.farms WHERE id=$1',[farm]);
      const [selected]=await db.query(`SELECT f.id AS "fieldId",f.name AS "fieldName",${coordinates} FROM agripak.fields f
        WHERE f.farm_id=$1 AND ($2::uuid IS NULL OR f.id=$2)
          AND ($2::uuid IS NOT NULL OR agripak.occupancy_geometry(f.boundary_geojson) IS NOT NULL)
          AND ($3::uuid[] IS NULL OR f.id=ANY($3))
        ORDER BY f.area_ha DESC,f.id LIMIT 1`,[farm,field ?? null,fields]);
      if (field && !selected) throw new NotFoundException('Field unavailable.');
      const site:Site={...record,...selected};
      const activities:Activity[]=site.fieldId && role!=='viewer'?await db.query(activityQuery+`
        AND a.farm_id=$1 AND a.field_id=$2 AND ($3::boolean OR EXISTS (
          SELECT FROM agripak.worker_assignments b JOIN agripak.workers w ON (w.farm_id,w.id)=(b.farm_id,b.worker_id)
          WHERE (b.farm_id,b.activity_id)=(a.farm_id,a.id) AND w.worker_code=$4 AND w.active AND b.status NOT IN ('cancelled','completed')))
        ORDER BY a.starts_at LIMIT 30`,[farm,site.fieldId,role!=='worker','auth:'+user.id]):[];
      return {site,activities};
    });
    if (site.latitude==null || site.longitude==null) return {site,thresholds:this.thresholds,weather:null,alerts:[]};
    const result=await this.snapshot(farm,site.latitude,site.longitude,manual,true);
    const alerts=activities.flatMap(activity=>this.activityRisks(result.snapshot,activity).map(event=>({...event,activityId:activity.id,kind:activity.kind})));
    if (notify && alerts.length && !result.stale) await this.database.run(async db=>{
      await this.access.require(db,farm,user.id,'readFields');
      for(const activity of activities) await this.notify(db,activity,this.activityRisks(result.snapshot,activity));
    });
    return {site,thresholds:this.thresholds,weather:result.snapshot.forecast,updatedAt:new Date(result.snapshot.currentAt).toISOString(),
      forecastAt:new Date(result.snapshot.forecastAt).toISOString(),stale:result.stale,refreshLimited:result.refreshLimited,location:result.location,alerts};
  }

  private async snapshot(farm:string,latitude:number,longitude:number,manual=false,resolve=false) {
    const identifier=key(latitude,longitude);
    const [stored]=await this.database.run(db=>db.query(`SELECT snapshot,resolved_location AS location FROM agripak.weather_records
      WHERE farm_id=$1 AND location_key=$2`,[farm,identifier])) as {snapshot:Snapshot;location?:Location}[];
    const [result,location]=await Promise.all([
      this.cache.weather(identifier,latitude,longitude,stored?.snapshot,manual).catch(()=>{
        throw new ServiceUnavailableException('Open-Meteo is unavailable and no saved forecast covers this location.');
      }),
      resolve?this.cache.location(latitude,longitude,this.config.get<string>('GEOAPIFY_API_KEY')?.trim(),stored?.location):stored?.location,
    ]);
    if (stored?.snapshot?.currentAt!==result.snapshot.currentAt || (location && !stored?.location)) {
      await this.database.run(async db=>{
        const c=result.snapshot.forecast.current;
        await db.query(`INSERT INTO agripak.weather_records(farm_id,provider,observed_at,temperature_c,humidity_pct,precipitation_mm,wind_kph,
          location_key,snapshot,resolved_location) VALUES($1,'Open-Meteo',$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb)
          ON CONFLICT(farm_id,location_key) WHERE location_key IS NOT NULL DO UPDATE SET
          observed_at=excluded.observed_at,temperature_c=excluded.temperature_c,humidity_pct=excluded.humidity_pct,
          precipitation_mm=excluded.precipitation_mm,wind_kph=excluded.wind_kph,snapshot=excluded.snapshot,
          resolved_location=coalesce(excluded.resolved_location,weather_records.resolved_location)
          WHERE weather_records.observed_at<=excluded.observed_at`,[farm,new Date(result.snapshot.currentAt).toISOString(),
          c.temperature_2m,c.relative_humidity_2m,c.precipitation,c.wind_speed_10m,identifier,JSON.stringify(result.snapshot),location?JSON.stringify(location):null]);
        await db.query(`DELETE FROM agripak.weather_records WHERE farm_id=$1 AND location_key IS NOT NULL AND id IN
          (SELECT id FROM agripak.weather_records WHERE farm_id=$1 AND location_key IS NOT NULL ORDER BY observed_at DESC,id OFFSET 24)`,[farm]);
      });
    }
    return {...result,location};
  }

  private activityRisks(snapshot:Snapshot,activity:Activity) {
    const {hourly,offset}=snapshot.forecast;
    const start=Math.max(Date.now()-3600000,+new Date(activity.startsAt)-3600000);
    const end=+new Date(activity.endsAt);
    const points:Point[]=hourly.filter(point=>{
      const instant=weatherEpoch(point.time,offset);
      return instant>=start && instant<=end;
    });
    return risks(points,activity.kind,this.thresholds);
  }

  private async notify(db:EntityManager,activity:Activity,events:ReturnType<typeof risks>) {
    for (const event of events) {
      const eventKey=activity.id+':'+new Date(activity.startsAt).toISOString().slice(0,10)+':'+event.event;
      await db.query(`INSERT INTO agripak.notifications(farm_id,recipient_user_id,kind,title,body,activity_id,event_key)
        SELECT m.farm_id,m.user_id,'weather',$4,$5,$2,$3 FROM agripak.farm_memberships m
        JOIN agripak.activities a ON (a.farm_id,a.id)=(m.farm_id,$2)
        WHERE m.farm_id=$1 AND a.status IN ('planned','in_progress') AND (m.role IN ('owner','manager') OR (m.role='worker' AND EXISTS (
          SELECT FROM agripak.worker_assignments b JOIN agripak.workers w ON (w.farm_id,w.id)=(b.farm_id,b.worker_id)
          WHERE (b.farm_id,b.activity_id)=(a.farm_id,a.id) AND b.status NOT IN ('completed','cancelled') AND w.active AND w.worker_code='auth:'||m.user_id::text)))
        ON CONFLICT(farm_id,recipient_user_id,event_key) WHERE event_key IS NOT NULL DO NOTHING`,
        [activity.farmId,activity.id,eventKey,eventLabels[event.event],activity.fieldName+' · '+activity.kind+' · '+event.time.replace('T',' ')+' local forecast. Review conditions before the activity.']);
    }
  }

  private async check() {
    if(this.checking) return;
    this.checking=true;
    try {
      const activities:Activity[]=await this.database.run(db=>db.query(activityQuery+`
        AND agripak.occupancy_geometry(f.boundary_geojson) IS NOT NULL ORDER BY a.starts_at,a.id LIMIT 24 OFFSET $1`,[this.offset]));
      this.offset=activities.length===24?this.offset+24:0;
      for(const activity of activities) {
        try {
          const result=await this.snapshot(activity.farmId,activity.latitude,activity.longitude);
          if(!result.stale) await this.database.run(db=>this.notify(db,activity,this.activityRisks(result.snapshot,activity)));
        } catch { /* Keep other farms eligible when one location is unavailable. */ }
      }
    } catch { this.logger.warn('Scheduled weather checks temporarily unavailable.'); }
    finally { this.checking=false; }
  }

  notifications(user:Identity) {
    return this.database.run(async db=>{
      const visible=`n.recipient_user_id=$1 AND EXISTS (SELECT FROM agripak.farm_memberships m WHERE (m.farm_id,m.user_id)=(n.farm_id,$1)
        ${user.teamEnabled?"AND (m.role::text<>'supervisor' OR EXISTS (SELECT FROM agripak.team_fields s WHERE (s.farm_id,s.field_id,s.user_id)=(n.farm_id,a.field_id,$1)))":''})`;
      const [count]=await db.query(`SELECT count(*)::int AS unread FROM agripak.notifications n
        LEFT JOIN agripak.activities a ON (a.farm_id,a.id)=(n.farm_id,n.activity_id)
        WHERE ${visible} AND n.read_at IS NULL`,[user.id]);
      const entries=await db.query(`SELECT n.id,n.title,n.body,n.created_at AS "createdAt",n.read_at AS "readAt",n.farm_id AS "farmId",
        a.id AS "activityId",f.name AS farm FROM agripak.notifications n JOIN agripak.farms f ON f.id=n.farm_id
        LEFT JOIN agripak.activities a ON (a.farm_id,a.id)=(n.farm_id,n.activity_id)
        WHERE ${visible} ORDER BY n.created_at DESC,n.id LIMIT 50`,[user.id]);
      return {entries,unread:count.unread};
    });
  }

  mark(user:Identity,id:string,read:boolean) {
    return this.database.run(async db=>{
      const [record]=await db.query(`WITH changed AS (UPDATE agripak.notifications SET read_at=CASE WHEN $3 THEN coalesce(read_at,now()) ELSE NULL END
        WHERE recipient_user_id=$1 AND id=$2 RETURNING id) SELECT id FROM changed`,[user.id,id,read]);
      if(!record) throw new NotFoundException('Notification unavailable.');
      return record;
    });
  }
}
