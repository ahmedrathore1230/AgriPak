
import {BadRequestException,HttpException,Injectable,NotFoundException} from '@nestjs/common';
import type {Identity} from '../auth/identity.js';
import {ApplicationDatabase} from '../database/database.module.js';
import {FarmAccess} from '../farms/farm-access.js';
import {PlanningService} from '../farms/planning.service.js';
import {ProductionFinanceService} from '../farms/production-finance.service.js';
import {WeatherService} from '../farms/weather.service.js';
import {clean,intervention} from './copilot-policy.js';
import {normalize} from './grounding-model.js';
import {GeminiProvider} from './gemini-provider.js';
import {sanitizeImages} from './crop-images.js';
import type {CropUpload} from './crop-images.js';
import {estimateYield} from './yield-model.js';
import type {HarvestSample,YieldInputs} from './yield-model.js';

type Cycle={id:string;fieldId:string;fieldName:string;cropTypeId:string;cropName:string;seasonName:string;variety?:string;stage?:string};
type Field={id:string;name:string;acres:number};
type Selection={fieldId?:string;cycleId?:string;field?:string;crop?:string};

@Injectable()
export class CropIntelligence {
  private readonly usage=new Map<string,number>();
  constructor(private readonly db:ApplicationDatabase,private readonly access:FarmAccess,private readonly planning:PlanningService,
    private readonly finance:ProductionFinanceService,private readonly weather:WeatherService,private readonly gemini:GeminiProvider) {}

  async options(user:Identity,farm:string) {
    const fields=await this.db.run(async db=>{
      const role=await this.access.require(db,farm,user.id,'readFields');
      const scope=await this.access.fieldScope(db,farm,user.id,role);
      return db.query('SELECT id,name,(area_ha*2.4710538147)::float8 AS acres FROM agripak.fields WHERE farm_id=$1 AND ($2::uuid[] IS NULL OR id=ANY($2)) ORDER BY name,id',[farm,scope]) as Promise<Field[]>;
    });
    const crops=await this.planning.crops(user,farm);
    return {fields,cycles:crops.cycles as Cycle[]};
  }

  private async selection(user:Identity,farm:string,input:Selection,required:boolean) {
    const available=await this.options(user,farm);
    const candidates=available.cycles.filter(cycle=>(!input.cycleId||cycle.id===input.cycleId)&&
      (!input.fieldId||cycle.fieldId===input.fieldId)&&(!input.crop||normalize(cycle.cropName).includes(normalize(input.crop)))&&
      (!input.field||normalize(cycle.fieldName).includes(normalize(input.field))));
    const active=candidates.filter(cycle=>!['harvested','cancelled'].includes(cycle.stage??''));
    const cycle=candidates.length===1?candidates[0]:!input.cycleId&&active.length===1?active[0]:undefined;
    const named=available.fields.filter(field=>input.field&&normalize(field.name).includes(normalize(input.field)));
    const field=available.fields.find(field=>field.id===(input.fieldId??cycle?.fieldId))??
      (!input.fieldId && named.length===1?named[0]:undefined);
    if(input.fieldId&&!field||input.cycleId&&!cycle||input.field&&(!field||named.length!==1)||
      input.crop&&!candidates.length)throw new NotFoundException('The requested crop or field is unavailable in this farm. Check the field and crop cycle.');
    if(required&&!cycle)throw new BadRequestException('Select one field and crop cycle in Yield Prediction.');
    return {cycle,field,available};
  }

  private async weatherContext(user:Identity,farm:string,field:string) {
    try {
      const result=await this.weather.load(user,farm,field,false,false);
      const point=result.weather?.current;
      return point?{temperature:point.temperature_2m,humidity:point.relative_humidity_2m,rain:point.rain,
        day:point.time,stale:result.stale===true}:null;
    } catch {return null;}
  }

  async diagnosis(user:Identity,farm:string|null,input:Selection&{symptoms?:string;durationDays?:number;affectedPercent?:number},
    files:CropUpload[],signal:AbortSignal,save:boolean) {
    if(intervention.test(input.symptoms??''))throw new BadRequestException('Describe the crop symptoms or ask a crop health question.');
    if(save&&(!farm||!input.fieldId))throw new BadRequestException('Select a farm and field to save the analysis.');
    if(save&&farm)await this.db.run(db=>this.access.require(db,farm,user.id,'recordField'));
    const now=Date.now();
    for(const [id,time] of this.usage)if(now-time>15000)this.usage.delete(id);
    if(this.usage.has(user.id))throw new HttpException('Wait briefly before sending more crop photos.',429);
    this.usage.set(user.id,now);
    const images=await sanitizeImages(files);
    const context=farm?await this.selection(user,farm,input,false):undefined;
    const [result,weather]=await Promise.all([
      this.gemini.assess(images,JSON.stringify({observations:clean(input.symptoms??'').slice(0,1200),days:input.durationDays,
        affectedPercentReportedByUser:input.affectedPercent}),signal),
      farm&&context?.field?this.weatherContext(user,farm,context.field.id):null,
    ]);
    signal.throwIfAborted();
    const payload={...result,weather,field:context?.field?.name,crop:context?.cycle?.cropName,cycleId:context?.cycle?.id,
      observations:{durationDays:input.durationDays,affectedPercent:input.affectedPercent}};
    if(save&&farm&&context?.field) {
      const [record]=await this.db.run(async db=>{
        const role=await this.access.require(db,farm,user.id,'recordField');
        const fields=await this.access.fieldScope(db,farm,user.id,role);
        if(fields&&!fields.includes(context.field!.id))throw new NotFoundException('Field unavailable.');
        return db.query(`INSERT INTO agripak.ai_disease_analyses(farm_id,field_id,cycle_id,provider,model,status,diagnosis,result)
          VALUES($1,$2,$3,'gemini',$4,'completed',$5,$6::jsonb) RETURNING id,created_at AS "createdAt"`,
          [farm,context.field!.id,input.cycleId??context.cycle?.id??null,result.model,result.assessment.condition||result.assessment.status,JSON.stringify(payload)]);
      });
      return {...payload,...record};
    }
    return payload;
  }

  async predict(user:Identity,farm:string,input:Selection&YieldInputs,save:boolean) {
    if(save)await this.db.run(db=>this.access.require(db,farm,user.id,'recordField'));
    const {cycle,field,available}=await this.selection(user,farm,input,true);
    if(!cycle||!field)throw new BadRequestException('Select one field and crop cycle.');
    const allowed=available.cycles.filter(item=>item.cropTypeId===cycle.cropTypeId&&item.stage==='harvested');
    const eligible=new Set(allowed.map(item=>item.id));
    const sameVariety=new Set(allowed.filter(item=>cycle.variety&&normalize(item.variety??'')===normalize(cycle.variety)).map(item=>item.id));
    const harvests=await this.finance.harvests(user,farm) as HarvestSample[];
    const calculation=estimateYield(harvests,{id:cycle.id,fieldId:field.id,crop:cycle.cropName,acres:field.acres},input,eligible,sameVariety);
    if(calculation.status==='insufficient')return calculation;
    const [weather,activity]=await Promise.all([this.weatherContext(user,farm,field.id),this.db.run(async db=>{
      const role=await this.access.require(db,farm,user.id,'readFields');
      const fields=await this.access.fieldScope(db,farm,user.id,role);
      if(fields&&!fields.includes(field.id))throw new NotFoundException('Field unavailable.');
      const irrigation=await db.query(`SELECT kind,status,count(*)::int AS count FROM agripak.activities
        WHERE farm_id=$1 AND cycle_id=$2 AND kind IN ('irrigation','fertilizer') GROUP BY kind,status ORDER BY kind,status`,[farm,cycle.id]);
      const consumption=await db.query(`SELECT i.name,i.unit,sum(t.quantity)::float8 AS quantity
        FROM agripak.inventory_transactions t JOIN agripak.inventory_items i ON (i.farm_id,i.id)=(t.farm_id,t.item_id)
        LEFT JOIN agripak.activities a ON (a.farm_id,a.id)=(t.farm_id,t.activity_id)
        WHERE t.farm_id=$1 AND t.direction='out' AND (a.cycle_id=$2 OR EXISTS(
          SELECT 1 FROM agripak.resource_requests r JOIN agripak.activities ra ON (ra.farm_id,ra.id)=(r.farm_id,r.activity_id)
          JOIN agripak.resource_request_items ri ON (ri.farm_id,ri.request_id)=(r.farm_id,r.id)
          CROSS JOIN LATERAL jsonb_array_elements(ri.fulfillment) AS event
          WHERE r.farm_id=t.farm_id AND ra.cycle_id=$2 AND ri.kind='supplies' AND (event->'refs') ? t.id::text))
        GROUP BY i.name,i.unit ORDER BY i.name,i.unit`,[farm,cycle.id]);
      return {irrigation,consumption};
    })]);
    const result={...calculation,cycle,field,weather,activity,period:{from:input.from,to:input.to},model:'comparable-cycle-median-v1',
      completeness:{harvests:calculation.sampleCount,price:calculation.pricePerKg!==null,weather:!!weather,activities:activity.irrigation.length>0,inventory:activity.consumption.length>0},
      risks:[...(!weather?['Weather context unavailable.']:weather.stale?['Weather snapshot is stale.']:[]),
        ...(calculation.sampleCount<3?['Limited comparable harvests.']:[]),
        ...(activity.irrigation.length?[]:['No recorded irrigation or fertilizer activity for this cycle.']),
        ...(calculation.pricePerKg===null?['No eligible price for gross revenue.']:[])],
      recommendations:['Check plant stand and soil moisture before changing irrigation or input plans.',
        'Record weighed harvest batches, losses and actual cultivated acres to improve comparison quality.']};
    if(save) {
      const [record]=await this.db.run(async db=>{
        const role=await this.access.require(db,farm,user.id,'recordField');
        const fields=await this.access.fieldScope(db,farm,user.id,role);
        if(fields&&(!fields.includes(field.id)||available.fields.some(item=>!fields.includes(item.id))))throw new NotFoundException('Field unavailable.');
        return db.query(`INSERT INTO agripak.ai_yield_predictions(farm_id,cycle_id,provider,model,status,input_snapshot,estimated_yield_kg)
          VALUES($1,$2,'agripak',$3,'completed',$4::jsonb,$5) RETURNING id,created_at AS "createdAt"`,
          [farm,cycle.id,result.model,JSON.stringify({input,result,scopeFields:fields}),result.baseline.productionKg]);
      });
      return {...result,...record};
    }
    return result;
  }

  history(user:Identity,farm:string,mode:'disease'|'yield') {
    return this.db.run(async db=>{
      const role=await this.access.require(db,farm,user.id,'readFields');
      const fields=await this.access.fieldScope(db,farm,user.id,role);
      if(mode==='disease')return db.query(`SELECT id,created_at AS "createdAt",model,result FROM agripak.ai_disease_analyses
        WHERE farm_id=$1 AND result IS NOT NULL AND ($2::uuid[] IS NULL OR field_id=ANY($2)) ORDER BY created_at DESC,id LIMIT 40`,[farm,fields]);
      const rows=await db.query(`SELECT id,created_at AS "createdAt",model,input_snapshot->'result' AS result FROM agripak.ai_yield_predictions
        WHERE farm_id=$1 AND input_snapshot ? 'result'
        AND ($2::text[] IS NULL OR (
          (input_snapshot->'result'->'field'->>'id')=ANY($2)
          AND jsonb_typeof(input_snapshot->'scopeFields')='array'
          AND input_snapshot->'scopeFields' <@ to_jsonb($2)
        )) ORDER BY created_at DESC,id LIMIT 40`,[farm,fields]);
      if(role==='owner'||role==='accountant')return rows;
      for(const {result} of rows) {
        result.pricePerKg=null;result.priceSource='unavailable';
        result.completeness.price=false;
        for(const scenario of [result.baseline,result.alternative,...result.range])if(scenario)scenario.grossRevenue=null;
        for(const item of result.historical)item.recordedRevenue=null;
      }
      return rows;
    });
  }
}
