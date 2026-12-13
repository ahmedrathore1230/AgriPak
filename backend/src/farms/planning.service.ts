import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { Identity } from '../auth/identity.js';
import { ApplicationDatabase } from '../database/database.module.js';
import { FarmAccess } from './farm-access.js';
import type { Permission, Role } from './farm-access.js';
import { scheduleUnits, stages } from './planning.dto.js';
import type { ActivityInput, CropTypeInput, CycleInput, SeasonInput } from './planning.dto.js';

type Table = 'crop_types' | 'growing_seasons' | 'crop_cycles' | 'activities';
const scheduledKinds = "('irrigation','fertilizer','pesticide')";
const cycleStage = "coalesce(c.lifecycle_stage, CASE c.status WHEN 'in_progress' THEN 'growing' WHEN 'completed' THEN 'harvested' ELSE c.status::text END)";

function planningError(error: unknown): never {
  const failure = error as { code?: string; constraint?: string };
  if (failure?.constraint === 'crop_catalog_name_unique') throw new ConflictException('A crop with that name already exists in this catalog.');
  if (failure?.constraint === 'crop_cycle_field_overlap') throw new ConflictException('This field already has a crop cycle during those dates.');
  if (failure?.constraint === 'crop_cycle_season_dates') throw new BadRequestException('Planting and expected harvest must fall within the selected season.');
  if (failure?.constraint === 'season_existing_crop_dates') throw new ConflictException('These season dates would exclude a saved crop cycle.');
  if (failure?.constraint === 'crop_cycle_crop_scope') throw new BadRequestException('Crop type unavailable for this farm.');
  if (failure?.code === '23505') throw new ConflictException('A record with these details already exists.');
  if (failure?.code === '23503') throw new ConflictException('A related record is unavailable or this record is still in use.');
  if (failure?.code === '23514') throw new BadRequestException('Invalid dates, status or application quantity.');
  throw error;
}

@Injectable()
export class PlanningService {
  constructor(private readonly database: ApplicationDatabase, private readonly access: FarmAccess) {}

  private scoped<T>(user: Identity, farmId: string, permission: Permission, run: (db: EntityManager, role: Role) => Promise<T>) {
    return this.database.run(async db => {
      const role = await this.access.require(db, farmId, user.id, permission);
      try { return await run(db, role); } catch (error) { planningError(error); }
    });
  }

  private async write(db: EntityManager, table: Table, farmId: string, id: string | undefined,
    values: Record<string, string | number | null>, condition = '') {
    // SQL identifiers come exclusively from the server-defined tables and column names below.
    const columns = Object.keys(values);
    const parameters = Object.values(values);
    const positions = columns.map((_, index) => '$' + (index + 2));
    const [row] = id
      ? await db.query(`WITH updated AS (UPDATE agripak.${table} SET ${columns.map((column,index) => column + '=' + positions[index]).join(',')}
          WHERE farm_id=$1 AND id=$${parameters.length + 2} ${condition} RETURNING id) SELECT id FROM updated`, [farmId, ...parameters, id])
      : await db.query(`INSERT INTO agripak.${table} (farm_id,${columns.join(',')}) VALUES ($1,${positions.join(',')}) RETURNING id`, [farmId, ...parameters]);
    if (!row) throw new NotFoundException('Record unavailable.');
    return row as { id: string };
  }

  crops(user: Identity, farmId: string) {
    return this.scoped(user, farmId, 'readFields', async (db,role) => {
      const fields=await this.access.fieldScope(db,farmId,user.id,role);
      const cropTypes = await db.query(`SELECT id,name,code,farm_id IS NULL AS shared FROM agripak.crop_types
        WHERE farm_id IS NULL OR farm_id=$1 ORDER BY name,id`, [farmId]);
      const seasons = await db.query(`SELECT id,name,COALESCE(season_kind,'other') AS kind,starts_on::text AS "startsOn",ends_on::text AS "endsOn"
        FROM agripak.growing_seasons WHERE farm_id=$1 ORDER BY starts_on DESC,name`, [farmId]);
      const cycles = await db.query(`SELECT c.id,c.field_id AS "fieldId",c.season_id AS "seasonId", c.crop_type_id AS "cropTypeId",
        f.name AS "fieldName", t.name AS "cropName", s.name AS "seasonName", c.variety,
        c.starts_on::text AS "startsOn",c.ends_on::text AS "endsOn", ${cycleStage} AS stage
        FROM agripak.crop_cycles c JOIN agripak.fields f ON (f.farm_id,f.id)=(c.farm_id,c.field_id)
        JOIN agripak.growing_seasons s ON (s.farm_id,s.id)=(c.farm_id,c.season_id)
        JOIN agripak.crop_types t ON t.id=c.crop_type_id AND (t.farm_id IS NULL OR t.farm_id=c.farm_id)
        WHERE c.farm_id=$1 AND ($2::uuid[] IS NULL OR c.field_id=ANY($2)) ORDER BY c.starts_on DESC,c.id`, [farmId,fields]);
      return { cropTypes:fields?cropTypes.filter((crop:{id:string})=>cycles.some((cycle:{cropTypeId:string})=>cycle.cropTypeId===crop.id)):cropTypes,
        seasons:fields?seasons.filter((season:{id:string})=>cycles.some((cycle:{seasonId:string})=>cycle.seasonId===season.id)):seasons, cycles };
    });
  }

  cropType(user: Identity, farmId: string, body: CropTypeInput, id?: string) {
    return this.scoped(user, farmId, 'manageOperations', async db => {
      const saved = await this.write(db, 'crop_types', farmId, id, {name:body.name});
      const [record] = await db.query('SELECT id,code FROM agripak.crop_types WHERE farm_id=$1 AND id=$2', [farmId,saved.id]);
      return record;
    });
  }

  season(user: Identity, farmId: string, body: SeasonInput, id?: string) {
    if (body.endsOn < body.startsOn) throw new BadRequestException('Season end must be on or after its start.');
    return this.scoped(user, farmId, 'manageOperations', db => this.write(db, 'growing_seasons', farmId, id, {
      name: body.name, season_kind: body.kind, starts_on: body.startsOn, ends_on: body.endsOn,
    }));
  }

  cycle(user: Identity, farmId: string, body: CycleInput, id?: string) {
    if (body.endsOn < body.startsOn) throw new BadRequestException('Expected harvest must be on or after planting.');
    return this.scoped(user, farmId, 'manageOperations', async db => {
      const [field] = await db.query('SELECT 1 FROM agripak.fields WHERE farm_id=$1 AND id=$2', [farmId,body.fieldId]);
      if (!field) throw new NotFoundException('Field unavailable.');
      return this.write(db, 'crop_cycles', farmId, id, {
        field_id: body.fieldId, season_id: body.seasonId, crop_type_id: body.cropTypeId, variety: body.variety ?? null,
        starts_on: body.startsOn, ends_on: body.endsOn, status: stages[body.stage], lifecycle_stage: body.stage,
      });
    });
  }

  private scheduleQuery(db: EntityManager, role: Role, farmId: string, userId: string, upcoming = false, activityId?: string) {
    const workerFilter = role === 'worker' ? `AND EXISTS (SELECT 1 FROM agripak.worker_assignments a
      JOIN agripak.workers w ON (w.farm_id,w.id)=(a.farm_id,a.worker_id)
      WHERE (a.farm_id,a.activity_id)=(act.farm_id,act.id) AND w.worker_code=$2 AND w.active AND a.status <> 'cancelled')` : '';
    const scopeFilter=role==='supervisor'?'AND EXISTS (SELECT FROM agripak.team_fields a WHERE (a.farm_id,a.field_id,a.user_id)=(act.farm_id,act.field_id,$2))':'';
    return db.query(`SELECT act.id,act.field_id AS "fieldId", f.name AS "fieldName",act.cycle_id AS "cycleId",t.name AS "cropName",
      act.kind,act.status,act.starts_at AS "startsAt",act.ends_at AS "endsAt",
      act.completed_at AS "completedAt",act.notes AS description, act.quantity::float8 AS quantity,act.unit
      FROM agripak.activities act JOIN agripak.fields f ON (f.farm_id,f.id)=(act.farm_id,act.field_id)
      LEFT JOIN agripak.crop_cycles c ON (c.farm_id,c.field_id,c.id)=(act.farm_id,act.field_id,act.cycle_id)
      LEFT JOIN agripak.crop_types t ON t.id=c.crop_type_id AND (t.farm_id IS NULL OR t.farm_id=c.farm_id)
      WHERE act.farm_id=$1 AND ${activityId ? 'act.id=$' + (role==='worker'||role==='supervisor'?3:2) : 'act.kind IN ' + scheduledKinds} ${workerFilter} ${scopeFilter}
      ${upcoming ? "AND act.status IN ('planned','in_progress') AND act.ends_at >= now()" : ''}
      ORDER BY act.starts_at,act.id`, [farmId,...(role==='worker'?['auth:'+userId]:role==='supervisor'?[userId]:[]),...(activityId?[activityId]:[])]);
  }

  schedule(user: Identity, farmId: string) {
    return this.scoped(user, farmId, 'scopedTasks', (db, role) => this.scheduleQuery(db, role, farmId, user.id));
  }

  activityById(user: Identity, farmId: string, id: string) {
    return this.scoped(user,farmId,'scopedTasks',async (db,role)=>{
      const [activity]=await this.scheduleQuery(db,role,farmId,user.id,false,id);
      if(!activity) throw new NotFoundException('Activity unavailable.');
      return activity;
    });
  }

  progress(user:Identity,farmId:string,id:string,status:'in_progress'|'completed') {
    return this.scoped(user,farmId,'scopedTasks',async (db,role)=>{
      if(!['owner','manager','supervisor'].includes(role))throw new NotFoundException('Activity unavailable.');
      const fields=await this.access.fieldScope(db,farmId,user.id,role);
      const [row]=await db.query(`WITH changed AS (UPDATE agripak.activities SET status=$3,
        completed_at=CASE WHEN $3='completed' THEN now() END
        WHERE farm_id=$1 AND id=$2 AND status IN ('planned','in_progress')
        AND ($4::uuid[] IS NULL OR field_id=ANY($4)) RETURNING id) SELECT id FROM changed`,[farmId,id,status,fields]);
      if(!row)throw new NotFoundException('Activity unavailable.');
      return row;
    });
  }

  summary(user: Identity, farmId: string) {
    return this.scoped(user, farmId, 'readFields', async (db, role) => {
      const scope=await this.access.fieldScope(db,farmId,user.id,role);
      const activeCrops = await db.query(`SELECT c.id,c.field_id AS "fieldId",t.name AS "cropName",t.code AS "cropCode",${cycleStage} AS stage
        FROM agripak.crop_cycles c JOIN agripak.farms f ON f.id=c.farm_id
        JOIN agripak.crop_types t ON t.id=c.crop_type_id AND (t.farm_id IS NULL OR t.farm_id=c.farm_id)
        WHERE c.farm_id=$1 AND c.status='in_progress' AND ($2::uuid[] IS NULL OR c.field_id=ANY($2))
          AND (now() AT TIME ZONE f.timezone)::date BETWEEN c.starts_on AND c.ends_on
        ORDER BY c.starts_on DESC,c.id`, [farmId,scope]);
      let upcoming = [];
      if (role !== 'viewer'&&role!=='accountant') upcoming = await this.scheduleQuery(db, role, farmId, user.id, true);
      return { activeCrops, upcoming };
    });
  }

  activity(user: Identity, farmId: string, body: ActivityInput, id?: string) {
    const startsAt = Date.parse(body.startsAt);
    const endsAt = Date.parse(body.endsAt);
    if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt) || endsAt <= startsAt) throw new BadRequestException('Activity end must be after its start.');
    if ((body.quantity == null) !== (body.unit == null) ||
        (body.unit != null && !(scheduleUnits[body.kind] as readonly string[]).includes(body.unit))) {
      throw new BadRequestException('Enter a quantity and a compatible unit together.');
    }
    return this.scoped(user, farmId, 'manageOperations', async db => {
      const [field] = await db.query('SELECT 1 FROM agripak.fields WHERE farm_id=$1 AND id=$2', [farmId,body.fieldId]);
      if (!field) throw new NotFoundException('Field unavailable.');
      if (body.cycleId) {
        const [cycle] = await db.query('SELECT 1 FROM agripak.crop_cycles WHERE farm_id=$1 AND field_id=$2 AND id=$3', [farmId,body.fieldId,body.cycleId]);
        if (!cycle) throw new BadRequestException('Select a crop cycle assigned to this field.');
      }
      let completedAt = null;
      if (body.status === 'completed') {
        const [current] = id ? await db.query(`SELECT completed_at FROM agripak.activities WHERE farm_id=$1 AND id=$2 AND kind IN ${scheduledKinds} FOR UPDATE`, [farmId,id]) : [];
        const completed = current?.completed_at ? new Date(current.completed_at) : new Date();
        if (completed.getTime() < startsAt) throw new BadRequestException('An activity cannot be completed before its scheduled start.');
        completedAt = completed.toISOString();
      }
      return this.write(db, 'activities', farmId, id, {
        field_id:body.fieldId, cycle_id:body.cycleId ?? null, kind:body.kind, status:body.status,
        starts_at:body.startsAt, ends_at:body.endsAt, completed_at:completedAt, notes:body.description ?? null,
        quantity:body.quantity ?? null, unit:body.unit ?? null,
      }, `AND kind IN ${scheduledKinds}`);
    });
  }

  remove(user: Identity, farmId: string, table: Table, id: string) {
    return this.scoped(user, farmId, 'manageOperations', async db => {
      const [deleted] = await db.query(`WITH removed AS (DELETE FROM agripak.${table} WHERE farm_id=$1 AND id=$2
        ${table === 'activities' ? 'AND kind IN ' + scheduledKinds : ''} RETURNING id) SELECT id FROM removed`, [farmId,id]);
      if (!deleted) throw new NotFoundException('Record unavailable.');
    });
  }
}
