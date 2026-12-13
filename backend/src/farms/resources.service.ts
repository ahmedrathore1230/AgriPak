
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { Identity } from '../auth/identity.js';
import { ApplicationDatabase } from '../database/database.module.js';
import { FarmAccess } from './farm-access.js';
import { BookingInput, ResourceInput, ResourceKind, StockInput } from './resource.dto.js';
import { validateDetails } from './resource-details.js';

const catalog = {
  equipment: { table: 'equipment', columns: ['name','active','machinery_type','condition','maintenance_status'],
    select: 'r.id,r.asset_code AS code,r.name,r.active,r.machinery_type AS "machineryType",r.condition,r.maintenance_status AS maintenance' },
  workforce: { table: 'workers', columns: ['display_name','active','contact_phone','specialization'],
    select: "r.id,CASE WHEN r.worker_code LIKE 'auth:%' THEN NULL ELSE r.worker_code END AS code,r.display_name AS name,r.active,r.contact_phone AS phone,r.specialization,r.worker_code LIKE 'auth:%' AS linked" },
  inventory: { table: 'inventory_items', columns: ['name','kind','unit','minimum_stock'],
    select: 'r.id,r.sku AS code,r.name,r.kind AS category,r.unit,r.minimum_stock::float8 AS "minimumStock"' },
};
const signedStock = "coalesce(sum(CASE WHEN t.direction='in' THEN t.quantity ELSE -t.quantity END),0)";
const balance = `(SELECT ${signedStock}::float8 FROM agripak.inventory_transactions t WHERE (t.farm_id,t.item_id)=(r.farm_id,r.id))`;
const bookingTables = {
  equipment: { table: 'equipment_allocations', resource: 'equipment_id' },
  workforce: { table: 'worker_assignments', resource: 'worker_id' },
};
const activeStatuses = ['planned','in_progress'];

function bookingTable(kind: ResourceKind) {
  if (kind === ResourceKind.Inventory) throw new BadRequestException('Inventory is managed through stock movements.');
  return bookingTables[kind];
}

function databaseConflict(error: unknown): never {
  const failure = error as { code?: string; constraint?: string };
  if (failure.constraint === 'workers_farm_normalized_cnic') throw new ConflictException('This CNIC is already registered on this farm.');
  if (failure.constraint === 'equipment_farm_serial_identity') throw new ConflictException('This manufacturer and serial number are already registered on this farm.');
  if (failure.constraint === 'stock_completed_activity') throw new BadRequestException('Select a completed activity for consumption.');
  if (failure.constraint === 'stock_nonnegative') throw new ConflictException('Insufficient stock for this movement.');
  if (failure.constraint === 'stock_activity_consumption') throw new ConflictException('Consumption is already recorded for this item and activity.');
  if (failure.code === '23503') throw new ConflictException('This record is referenced by assignments or stock history.');
  if (failure.code === '23505') throw new ConflictException('This resource or movement already exists.');
  throw error;
}

@Injectable()
export class ResourcesService {
  constructor(private readonly database: ApplicationDatabase, private readonly access: FarmAccess) {}

  private run<T>(user: Identity, farm: string, work: (db: EntityManager) => Promise<T>, read = false, transaction?: EntityManager) {
    const execute = async (db: EntityManager) => {
      await this.access.require(db, farm, user.id, read ? 'read' : 'manageOperations');
      try { return await work(db); } catch (error) { databaseConflict(error); }
    };
    return transaction ? execute(transaction) : this.database.run(execute);
  }

  summary(user: Identity, farm: string) {
    return this.run(user, farm, async db => {
      const [summary] = await db.query(`SELECT
        (SELECT count(*)::int FROM agripak.equipment WHERE farm_id=$1) AS equipment,
        (SELECT count(*)::int FROM agripak.workers WHERE farm_id=$1) AS workforce,
        (SELECT count(*)::int FROM agripak.inventory_items r WHERE farm_id=$1) AS inventory,
        (SELECT count(*)::int FROM agripak.inventory_items r WHERE farm_id=$1 AND ${balance} <= r.minimum_stock) AS "lowStock"`, [farm]);
      return summary;
    }, true);
  }

  list(user: Identity, farm: string, kind: ResourceKind, financial=false) {
    return this.database.run(async db => {
      const role=await this.access.require(db,farm,user.id,financial?'manageFinances':'manageOperations');
      const canSeeCosts=!user.teamEnabled||role==='owner'||role==='accountant';
      const config = catalog[kind];
      const isInventory = kind === ResourceKind.Inventory;
      const extra = isInventory ? `,${balance} AS stock,${canSeeCosts?'agripak.stock_value(r.farm_id,r.id)::float8':'NULL'} AS valuation`
        : kind === ResourceKind.Equipment ? ',r.details'
        : ",r.details->>'designation' AS designation,CASE WHEN r.details ? 'cnic' THEN '*****-*******-' || right(r.details->>'cnic',1) END AS \"maskedCnic\"";
      const records = await db.query(`SELECT ${config.select}${extra}
        FROM agripak.${config.table} r WHERE r.farm_id=$1 ORDER BY 3, r.id`, [farm]);
      if (isInventory) {
        const movements = await db.query(`SELECT t.id,t.item_id AS "itemId",t.activity_id AS "activityId",t.direction,
          t.quantity::float8,${canSeeCosts?'t.unit_cost::float8':'NULL'} AS "unitCost",t.occurred_at AS "occurredAt",t.notes,
          r.name,r.unit,a.kind AS "activityKind",t.supplier,t.purchase_date AS "purchaseDate"
          FROM agripak.inventory_transactions t JOIN agripak.inventory_items r ON (r.farm_id,r.id)=(t.farm_id,t.item_id)
          LEFT JOIN agripak.activities a ON (a.farm_id,a.id)=(t.farm_id,t.activity_id)
          WHERE t.farm_id=$1 ORDER BY t.occurred_at DESC,t.id`, [farm]);
        return { records, movements };
      }
      const {table, resource} = bookingTable(kind);
      const bookings = await db.query(`SELECT b.id,b.${resource} AS "resourceId",b.activity_id AS "activityId",
        coalesce(a.field_id,b.field_id) AS "fieldId",f.name AS "fieldName",a.kind AS "activityKind",
        b.starts_at AS "startsAt",b.ends_at AS "endsAt",b.status,${kind === ResourceKind.Workforce ? 'b.duty,r.display_name' : 'NULL AS duty,r.name'} AS "resourceName"
        FROM agripak.${table} b JOIN agripak.${config.table} r ON (r.farm_id,r.id)=(b.farm_id,b.${resource})
        LEFT JOIN agripak.activities a ON (a.farm_id,a.id)=(b.farm_id,b.activity_id)
        JOIN agripak.fields f ON (f.farm_id,f.id)=(b.farm_id,coalesce(a.field_id,b.field_id))
        WHERE b.farm_id=$1 ORDER BY b.starts_at,b.id`, [farm]);
      const payroll = kind===ResourceKind.Workforce&&['owner','accountant'].includes(role) ? await db.query(`SELECT details->>'employmentType' AS name,
        sum((details->>'compensation')::numeric * CASE details->>'frequency'
          WHEN 'Daily' THEN 26 WHEN 'Weekly' THEN 52.0/12 ELSE 1 END)::float8 AS value
        FROM agripak.workers WHERE farm_id=$1 AND active AND details ? 'compensation' GROUP BY 1`,[farm]) : undefined;
      return { records, bookings, payroll };
    });
  }

  privateWorker(user: Identity, farm: string, id: string) {
    return this.run(user,farm,async db => {
      await this.access.require(db,farm,user.id,'manageFinances');
      const [worker] = await db.query('SELECT details FROM agripak.workers WHERE farm_id=$1 AND id=$2',[farm,id]);
      if (!worker) throw new NotFoundException('Worker unavailable.');
      return worker.details;
    });
  }

  save(user: Identity, farm: string, kind: ResourceKind, body: ResourceInput, id?: string) {
    return this.run(user, farm, async db => {
      const name = body.name.trim();
      if (!name) throw new BadRequestException('Enter a name.');
      const config = catalog[kind];
      if (body.details && kind === ResourceKind.Workforce) {
        await this.access.require(db,farm,user.id,'manageFinances');
        if (!body.phone?.match(/^[+\d][\d -]{6,24}$/) || !body.specialization?.trim()) {
          throw new BadRequestException('Provide a valid phone number and specialization.');
        }
      }
      const details = body.details ? validateDetails(kind,body.details) : undefined;
      const values = [name, body.active ?? true];
      let data: (string | number | boolean | null)[];
      switch (kind) {
        case ResourceKind.Equipment:
          if (!body.machineryType?.trim() || !body.condition || !body.maintenance) throw new BadRequestException('Provide machinery type, condition and maintenance status.');
          data = [...values, body.machineryType.trim(), body.condition, body.maintenance];
          break;
        case ResourceKind.Workforce:
          data = [...values, body.phone?.trim() || null, body.specialization?.trim() || null];
          break;
        case ResourceKind.Inventory: {
          if (!body.category || !body.unit?.trim()) throw new BadRequestException('Provide a category and unit.');
          if (id) {
            const [item] = await db.query('SELECT unit FROM agripak.inventory_items WHERE farm_id=$1 AND id=$2 FOR UPDATE',[farm,id]);
            if (!item) throw new NotFoundException('Resource unavailable.');
            if (item.unit !== body.unit.trim()) {
              const [movement] = await db.query('SELECT 1 FROM agripak.inventory_transactions WHERE farm_id=$1 AND item_id=$2 LIMIT 1',[farm,id]);
              if (movement) throw new ConflictException('The unit cannot change after a stock movement.');
            }
          }
          data = [name, body.category, body.unit.trim(), body.minimumStock ?? 0];
          break;
        }
      }
      const params = config.columns.map((_, index) => '$' + (index + 2));
      const mutation = id
        ? `UPDATE agripak.${config.table} SET ${config.columns.map((column, index) => column + '=' + params[index]).join(',')}
           WHERE farm_id=$1 AND id=$${data.length + 2}`
        : `INSERT INTO agripak.${config.table}(farm_id,${config.columns.join(',')}) VALUES($1,${params.join(',')})`;
      const [record] = await db.query(`WITH changed AS (${mutation} RETURNING *) SELECT ${config.select} FROM changed r`,
        id ? [farm,...data,id] : [farm,...data]);
      if (!record) throw new NotFoundException('Resource unavailable.');
      if (details) await db.query(`UPDATE agripak.${config.table} SET details=$3::jsonb WHERE farm_id=$1 AND id=$2`,
        [farm,record.id,JSON.stringify(details)]);
      return record;
    });
  }

  remove(user: Identity, farm: string, kind: ResourceKind, id: string, booking = false) {
    return this.run(user, farm, async db => {
      const table = booking ? bookingTable(kind).table : catalog[kind].table;
      if (!booking && kind === ResourceKind.Workforce) {
        const [worker] = await db.query('SELECT worker_code FROM agripak.workers WHERE farm_id=$1 AND id=$2 FOR UPDATE',[farm,id]);
        if (worker?.worker_code.startsWith('auth:')) throw new ConflictException('Manage linked accounts through farm membership.');
      }
      if (!booking && kind === ResourceKind.Inventory) {
        await db.query('SELECT id FROM agripak.inventory_items WHERE farm_id=$1 AND id=$2 FOR UPDATE',[farm,id]);
        const [movement] = await db.query('SELECT 1 FROM agripak.inventory_transactions WHERE farm_id=$1 AND item_id=$2 LIMIT 1',[farm,id]);
        if (movement) throw new ConflictException('Items with stock history cannot be deleted.');
      }
      const [removed] = await db.query(`WITH deleted AS (DELETE FROM agripak.${table} WHERE farm_id=$1 AND id=$2 RETURNING id)
        SELECT id FROM deleted`, [farm,id]);
      if (!removed) throw new NotFoundException('Record unavailable.');
    });
  }

  book(user: Identity, farm: string, kind: ResourceKind, body: BookingInput, id?: string, transaction?: EntityManager) {
    return this.run(user, farm, async db => {
      const { table, resource } = bookingTable(kind);
      const { resourceId, activityId, startsAt, endsAt, status } = body;
      let fieldId = body.fieldId;
      if (!Number.isFinite(+new Date(startsAt)) || !(+new Date(startsAt) < +new Date(endsAt))) {
        throw new BadRequestException('End time must be after start time.');
      }
      if (activityId) {
        const [activity] = await db.query('SELECT field_id,status FROM agripak.activities WHERE farm_id=$1 AND id=$2 FOR SHARE', [farm,activityId]);
        if (!activity || (fieldId && activity.field_id !== fieldId)) throw new BadRequestException('Select an activity for this farm and field.');
        if (activity.status === 'cancelled' && activeStatuses.includes(status)) throw new BadRequestException('A cancelled activity cannot be staffed or equipped.');
        fieldId = activity.field_id;
      }
      const [field] = fieldId ? await db.query('SELECT id FROM agripak.fields WHERE farm_id=$1 AND id=$2 FOR SHARE',[farm,fieldId]) : [];
      if (!field) throw new BadRequestException('Select a field or activity for this farm.');
      const [record] = await db.query(`SELECT active${kind === ResourceKind.Equipment ? ',maintenance_status' : ''}
        FROM agripak.${catalog[kind].table} WHERE farm_id=$1 AND id=$2 FOR UPDATE`,[farm,resourceId]);
      if (!record) throw new NotFoundException('Resource unavailable.');
      if (activeStatuses.includes(status)) {
        if (!record.active || record.maintenance_status === 'in_service') throw new ConflictException('This resource is unavailable.');
        const [conflict] = await db.query(`SELECT id FROM agripak.${table} WHERE farm_id=$1 AND ${resource}=$2
          AND starts_at < $4 AND ends_at > $3 AND status IN ('planned','in_progress') AND id IS DISTINCT FROM $5::uuid LIMIT 1`,
          [farm,resourceId,startsAt,endsAt,id ?? null]);
        if (conflict) throw new ConflictException('This resource already has an assignment during that time.');
      }
      const params = [farm,resourceId,activityId ?? null,fieldId,startsAt,endsAt,status];
      const worker = kind === ResourceKind.Workforce;
      const values = worker ? [...params,body.duty?.trim() || 'Field work'] : params;
      const mutation = id
        ? `UPDATE agripak.${table} SET ${resource}=$2,activity_id=$3,field_id=$4,starts_at=$5,ends_at=$6,status=$7${worker ? ',duty=$8' : ''}
           WHERE farm_id=$1 AND id=$${values.length + 1}`
        : `INSERT INTO agripak.${table}(farm_id,${resource},activity_id,field_id,starts_at,ends_at,status${worker ? ',duty' : ''})
           VALUES ($1,$2,$3,$4,$5,$6,$7${worker ? ',$8' : ''})`;
      const [saved] = await db.query(`WITH changed AS (${mutation} RETURNING id) SELECT id FROM changed`,id ? [...values,id] : values);
      if (!saved) throw new NotFoundException('Assignment unavailable.');
      return saved;
    }, false, transaction);
  }

  move(user: Identity, farm: string, body: StockInput, transaction?: EntityManager) {
    return this.run(user, farm, async db => {
      const {itemId, activityId, requestId, direction, quantity, occurredAt, unitCost} = body;
      // Lock the activity before the item so an activity edit cannot race a deduction.
      if (activityId) {
        const [activity] = await db.query('SELECT id FROM agripak.activities WHERE farm_id=$1 AND id=$2 FOR SHARE',[farm,activityId]);
        if (!activity) throw new BadRequestException('Select an activity for this farm.');
      }
      const [item] = await db.query('SELECT id FROM agripak.inventory_items WHERE farm_id=$1 AND id=$2 FOR UPDATE',[farm,itemId]);
      if (!item) throw new NotFoundException('Inventory item unavailable.');
      const [existing] = await db.query(`SELECT id,(item_id=$3 AND activity_id IS NOT DISTINCT FROM $4::uuid
        AND direction=$5 AND quantity=$6 AND occurred_at=$7 AND unit_cost IS NOT DISTINCT FROM $8::numeric
        AND notes IS NOT DISTINCT FROM $9::text AND supplier IS NOT DISTINCT FROM $10::text
        AND purchase_date IS NOT DISTINCT FROM $11::date) AS same
        FROM agripak.inventory_transactions WHERE farm_id=$1 AND request_id=$2`,
        [farm,requestId,itemId,activityId ?? null,direction,quantity,occurredAt,unitCost ?? null,body.notes?.trim() || null,
          body.supplier?.trim() || null,body.purchaseDate ?? null]);
      if (existing) {
        if (!existing.same) throw new ConflictException('This movement request has already been used.');
        return { id: existing.id };
      }
      const [movement] = await db.query(`INSERT INTO agripak.inventory_transactions
        (farm_id,item_id,activity_id,direction,quantity,occurred_at,notes,unit_cost,request_id,supplier,purchase_date)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
        [farm,itemId,activityId ?? null,direction,quantity,occurredAt,body.notes?.trim() || null,unitCost ?? null,requestId,
          body.supplier?.trim() || null,body.purchaseDate ?? null]);
      return movement;
    }, false, transaction);
  }
}
