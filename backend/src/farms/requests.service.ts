
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { Identity } from '../auth/identity.js';
import { ApplicationDatabase } from '../database/database.module.js';
import { FarmAccess } from './farm-access.js';
import { ResourceKind } from './resource.dto.js';
import { ResourcesService } from './resources.service.js';
import { FulfillmentInput, RequestAction, RequestInput } from './requests.dto.js';

const equipmentCategory = "coalesce(nullif(details->>'category',''),machinery_type)";
const catalogRate = `CASE WHEN details->>'ownership' IN ('Rented','Leased') THEN
  round((details->>'rentalCost')::numeric/nullif((details->>'rentalDays')::numeric,0),4) END`;
const supplies = `SELECT i.id,i.name,i.kind::text AS category,i.unit,
  CASE WHEN EXISTS (SELECT FROM agripak.inventory_transactions t WHERE (t.farm_id,t.item_id)=(i.farm_id,i.id)
    AND t.direction='in' AND t.unit_cost IS NOT NULL) THEN
    round(agripak.stock_value(i.farm_id,i.id)/nullif(b.stock,0),4)::float8 END AS price
  FROM agripak.inventory_items i CROSS JOIN LATERAL
  (SELECT sum(CASE WHEN t.direction='in' THEN t.quantity ELSE -t.quantity END) AS stock
    FROM agripak.inventory_transactions t WHERE (t.farm_id,t.item_id)=(i.farm_id,i.id)) b WHERE i.farm_id=$1`;

@Injectable()
export class RequestsService {
  constructor(private readonly database: ApplicationDatabase, private readonly access: FarmAccess, private readonly resources: ResourcesService) {}

  catalog(user:Identity,farm:string) {
    return this.database.run(async db => {
      await this.access.require(db,farm,user.id,'scopedTasks');
      const equipment = await db.query(`SELECT name,${equipmentCategory} AS category,'count' AS unit,
        CASE WHEN count(*)=count(${catalogRate}) AND min(${catalogRate})=max(${catalogRate})
          THEN min(${catalogRate})::float8 END AS price FROM agripak.equipment
        WHERE farm_id=$1 AND active GROUP BY 1,2 ORDER BY 2,1`,[farm]);
      return {equipment,supplies:await db.query(supplies + ' ORDER BY category,name',[farm])};
    });
  }

  list(user:Identity,farm:string) {
    return this.database.run(async db => {
      const role = await this.access.require(db,farm,user.id,'reviewRequests');
      const fields=await this.access.fieldScope(db,farm,user.id,role);
      return db.query(`SELECT r.id,r.code,r.title,r.status,r.priority,r.description,r.requested_on AS "requestedOn",
        r.starts_at AS "startsAt",r.ends_at AS "endsAt",r.field_id AS "fieldId",r.activity_id AS "activityId",
        r.created_by=$2 AS mine,r.history, f.name AS "farmName",
        coalesce(lines.items,'[]'::jsonb) AS items,lines.estimate::float8 AS estimate,coalesce(lines.actual,0)::float8 AS actual
        FROM agripak.resource_requests r JOIN agripak.farms f ON f.id=r.farm_id
        CROSS JOIN LATERAL (SELECT jsonb_agg(jsonb_build_object('id',i.id,'kind',i.kind,'name',i.name,'category',i.category,'unit',i.unit,
          'itemId',i.item_id,'quantity',i.quantity,'rentalDays',i.rental_days,'unitEstimate',i.unit_estimate,'estimateSource',i.estimate_source,
          'fulfilled',i.fulfilled,'actualCost',i.actual_cost,'lineTotal',i.unit_estimate*i.quantity*coalesce(i.rental_days,1))
          ORDER BY i.created_at,i.id) AS items,
          CASE WHEN count(*)=count(i.unit_estimate) THEN sum(i.unit_estimate*i.quantity*coalesce(i.rental_days,1)) END AS estimate,
          sum(i.actual_cost) AS actual FROM agripak.resource_request_items i
          WHERE (i.farm_id,i.request_id)=(r.farm_id,r.id)) lines
        WHERE r.farm_id=$1 AND ($3::boolean OR r.created_by=$2)
        AND ($4::uuid[] IS NULL OR r.field_id=ANY($4)) ORDER BY r.created_at DESC,r.id`,[farm,user.id,!['worker','supervisor'].includes(role),fields]);
    });
  }

  private async lock(db:EntityManager,user:Identity,farm:string,id:string) {
    const role = await this.access.require(db,farm,user.id,'scopedTasks');
    const fields=await this.access.fieldScope(db,farm,user.id,role);
    const [request] = await db.query('SELECT * FROM agripak.resource_requests WHERE farm_id=$1 AND id=$2 FOR UPDATE',[farm,id]);
    if (!request || (['worker','supervisor'].includes(role) && request.created_by!==user.id)
      || fields&&!fields.includes(request.field_id)) throw new NotFoundException('Request unavailable.');
    return request;
  }

  save(user:Identity,farm:string,body:RequestInput,id?:string) {
    return this.database.run(async db => {
      const role = await this.access.require(db,farm,user.id,'scopedTasks');
      const fields=await this.access.fieldScope(db,farm,user.id,role);
      if (id && (await this.lock(db,user,farm,id)).status!=='draft') throw new ConflictException('Only drafts can be edited.');
      if (!body.title.trim() || !(Date.parse(body.startsAt)<Date.parse(body.endsAt)) || body.requestedOn>body.startsAt.slice(0,10)) {
        throw new BadRequestException('Enter a title and valid request and required dates.');
      }
      let fieldId = body.fieldId;
      if (body.activityId) {
        const [activity] = await db.query(`SELECT a.field_id FROM agripak.activities a WHERE a.farm_id=$1 AND a.id=$2
          AND ($3::boolean OR EXISTS (SELECT FROM agripak.worker_assignments w JOIN agripak.workers p ON (p.farm_id,p.id)=(w.farm_id,w.worker_id)
            WHERE (w.farm_id,w.activity_id)=(a.farm_id,a.id) AND p.worker_code=$4 AND p.active)) FOR SHARE`,
          [farm,body.activityId,role!=='worker','auth:' + user.id]);
        if (!activity || (fieldId && fieldId!==activity.field_id)) throw new BadRequestException('Choose an activity matching the selected farm and field.');
        fieldId = activity.field_id;
      }
      if (fields&&(!fieldId||!fields.includes(fieldId)) || fieldId && !(await db.query('SELECT id FROM agripak.fields WHERE farm_id=$1 AND id=$2 FOR SHARE',[farm,fieldId])).length) {
        throw new BadRequestException('Choose a field from this farm.');
      }
      const values = [farm,body.title.trim(),fieldId ?? null,body.activityId ?? null,body.requestedOn,body.startsAt,body.endsAt,body.priority,body.description.trim()];
      const [saved] = id ? await db.query(`WITH changed AS (UPDATE agripak.resource_requests SET title=$2,field_id=$3,activity_id=$4,
        requested_on=$5,starts_at=$6,ends_at=$7,priority=$8,description=$9,updated_at=now() WHERE farm_id=$1 AND id=$10 RETURNING id,code)
        SELECT * FROM changed`,[...values,id]) : await db.query(`INSERT INTO agripak.resource_requests
        (farm_id,title,field_id,activity_id,requested_on,starts_at,ends_at,priority,description,created_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,code`,[...values,user.id]);
      if (id) await db.query('DELETE FROM agripak.resource_request_items WHERE farm_id=$1 AND request_id=$2',[farm,id]);
      for (const line of body.items) {
        let price: number | null = null;
        let unit = 'count', name = line.name, category = line.category;
        if (line.kind==='supplies') {
          const [item] = line.itemId ? await db.query(supplies + ' AND i.id=$2 FOR SHARE OF i',[farm,line.itemId]) : [];
          if (!item || line.rentalDays) throw new BadRequestException('Select a supply from this farm without a rental duration.');
          ({price,unit,name,category} = item);
        } else {
          if (line.itemId || !Number.isInteger(line.quantity) || line.quantity>50) throw new BadRequestException('Choose a quantity of 1 to 50 whole equipment assets.');
          const [asset] = await db.query(`SELECT count(*)::int AS count,CASE WHEN count(*)=count(${catalogRate})
            AND min(${catalogRate})=max(${catalogRate}) THEN min(${catalogRate})::float8 END AS price
            FROM agripak.equipment WHERE farm_id=$1 AND name=$2 AND ${equipmentCategory}=$3 AND active`,[farm,name,category]);
          if (!asset.count) throw new BadRequestException('Select an equipment type and name from this farm.');
          price = line.rentalDays ? asset.price : null;
        }
        const estimate = line.unitEstimate ?? price;
        await db.query(`INSERT INTO agripak.resource_request_items
          (farm_id,request_id,item_id,kind,category,name,unit,quantity,rental_days,unit_estimate,estimate_source)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,[farm,saved.id,line.itemId ?? null,line.kind,category,name,unit,line.quantity,
          line.rentalDays ?? null,estimate,line.unitEstimate!=null?'manual':price!=null?'catalog':'missing']);
      }
      return saved;
    });
  }

  action(user:Identity,farm:string,id:string,body:RequestAction) {
    return this.database.run(async db => {
      const request = await this.lock(db,user,farm,id);
      const {action} = body;
      const status = ({submit:'pending',approve:'approved',reject:'rejected',cancel:'cancelled',revise:'draft'})[action];
      if (action==='approve' || action==='reject' || (action==='cancel' && ['approved','partial'].includes(request.status))) {
        await this.access.require(db,farm,user.id,'approveBudget');
      } else if (request.created_by!==user.id) {
        await this.access.require(db,farm,user.id,'manageOperations');
      }
      const allowed = ({submit:['draft'],approve:['pending'],reject:['pending'],cancel:['draft','pending','approved','partial'],revise:['pending','rejected']})[action];
      if (!allowed.includes(request.status)) throw new ConflictException('This action is unavailable for the current status.');
      if (action==='approve' && (await db.query('SELECT 1 FROM agripak.resource_request_items WHERE farm_id=$1 AND request_id=$2 AND unit_estimate IS NULL LIMIT 1',[farm,id])).length) {
        throw new ConflictException('Every item needs a price before approval. Return the request to draft to complete estimates.');
      }
      const event = {action,by:user.id,at:new Date().toISOString(),note:body.note?.trim() || undefined};
      await db.query('UPDATE agripak.resource_requests SET status=$3,history=history || $4::jsonb,updated_at=now() WHERE farm_id=$1 AND id=$2',
        [farm,id,status,JSON.stringify([event])]);
      return {id,status};
    });
  }

  assets(user:Identity,farm:string,id:string,lineId:string) {
    return this.database.run(async db => {
      await this.access.require(db,farm,user.id,'manageOperations');
      const request = await this.lock(db,user,farm,id);
      const [line] = await db.query('SELECT name,category FROM agripak.resource_request_items WHERE farm_id=$1 AND request_id=$2 AND id=$3 AND kind=\'equipment\'',[farm,id,lineId]);
      if (!line) throw new NotFoundException('Equipment request item unavailable.');
      return db.query(`SELECT e.id,e.name,e.asset_code AS code FROM agripak.equipment e
        WHERE e.farm_id=$1 AND e.name=$2 AND ${equipmentCategory}=$3 AND active AND maintenance_status<>'in_service'
        AND NOT EXISTS (SELECT FROM agripak.equipment_allocations b WHERE b.farm_id=e.farm_id AND b.equipment_id=e.id
          AND b.status IN ('planned','in_progress') AND b.starts_at<$5 AND b.ends_at>$4) ORDER BY e.asset_code`,
        [farm,line.name,line.category,request.starts_at,request.ends_at]);
    });
  }

  fulfill(user:Identity,farm:string,id:string,body:FulfillmentInput) {
    return this.database.run(async db => {
      await this.access.require(db,farm,user.id,'manageOperations');
      const request = await this.lock(db,user,farm,id);
      const [line] = await db.query('SELECT * FROM agripak.resource_request_items WHERE farm_id=$1 AND request_id=$2 AND id=$3',[farm,id,body.lineId]);
      if (!line) throw new NotFoundException('Request item unavailable.');
      if (request.history.some((event:{operationId?:string})=>event.operationId===body.operationId)) throw new ConflictException('This fulfillment was already recorded.');
      if (!['approved','partial'].includes(request.status)) throw new ConflictException('Approve the request before fulfilling it.');
      const equipment = line.kind==='equipment';
      const quantity = equipment ? body.assets?.length : body.quantity;
      if (!quantity || Math.round((Number(line.fulfilled)+quantity)*10000)>Math.round(Number(line.quantity)*10000)) throw new BadRequestException('Quantity exceeds the remaining request.');
      const refs:string[] = [];
      let cost: number|string;
      if (equipment) {
        if (body.actualUnitCost==null) throw new BadRequestException('Enter the actual operating or rental cost per asset.');
        if (request.field_id && body.fieldId && request.field_id!==body.fieldId) throw new BadRequestException('Use the request field.');
        for (const asset of [...body.assets!].sort()) {
          if (line.fulfillment.some((entry:{assets?:string[]})=>entry.assets?.includes(asset))) throw new ConflictException('This asset was already used for this request item.');
          const [match] = await db.query(`SELECT id FROM agripak.equipment WHERE farm_id=$1 AND id=$2 AND name=$3 AND ${equipmentCategory}=$4 FOR UPDATE`,
            [farm,asset,line.name,line.category]);
          if (!match) throw new BadRequestException('Select equipment matching this request item.');
          const booking = await this.resources.book(user,farm,ResourceKind.Equipment,{
            resourceId:asset,fieldId:request.field_id ?? body.fieldId,activityId:request.activity_id ?? undefined,
            startsAt:new Date(request.starts_at).toISOString(),endsAt:new Date(request.ends_at).toISOString(),status:'planned',
          },undefined,db);
          refs.push(booking.id);
        }
        cost = Math.round(body.actualUnitCost*10000)*quantity/10000;
      } else {
        await db.query('SELECT id FROM agripak.inventory_items WHERE farm_id=$1 AND id=$2 FOR UPDATE',[farm,line.item_id]);
        const [pricing] = await db.query(`SELECT EXISTS (SELECT FROM agripak.inventory_transactions
          WHERE farm_id=$1 AND item_id=$2 AND direction='in' AND unit_cost IS NOT NULL) AS known`,[farm,line.item_id]);
        if (!pricing.known && body.actualUnitCost==null) throw new BadRequestException('This supply has no recorded receipt cost. Enter its actual cost per unit.');
        const movement = await this.resources.move(user,farm,{itemId:line.item_id, requestId:body.operationId,direction:'out',quantity,
          occurredAt:new Date().toISOString(),notes:'Resource request ' + request.code},db);
        refs.push(movement.id);
        const [record] = await db.query('SELECT greatest(0,-value_delta) AS cost FROM agripak.inventory_transactions WHERE farm_id=$1 AND id=$2',[farm,movement.id]);
        cost = pricing.known ? record.cost : body.actualUnitCost! * quantity;
      }
      const event = {action:'fulfill',by:user.id,at:new Date().toISOString(),operationId:body.operationId,lineId:line.id,quantity,cost,refs,assets:body.assets};
      const history = JSON.stringify([event]);
      await db.query(`UPDATE agripak.resource_request_items SET fulfilled=fulfilled+$4,actual_cost=actual_cost+$5,
        fulfillment=fulfillment || $6::jsonb,updated_at=now() WHERE farm_id=$1 AND request_id=$2 AND id=$3`,[farm,id,line.id,quantity,cost,history]);
      const pending = await db.query('SELECT 1 FROM agripak.resource_request_items WHERE farm_id=$1 AND request_id=$2 AND fulfilled<quantity LIMIT 1',[farm,id]);
      const status = pending.length?'partial':'fulfilled';
      await db.query('UPDATE agripak.resource_requests SET status=$3,history=history || $4::jsonb,updated_at=now() WHERE farm_id=$1 AND id=$2',[farm,id,status,history]);
      return {id,status};
    });
  }
}
