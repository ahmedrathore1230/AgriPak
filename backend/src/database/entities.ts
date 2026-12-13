import { EntitySchema } from 'typeorm';
import type { EntitySchemaColumnOptions, EntitySchemaOptions } from 'typeorm';

type Columns = Record<string, EntitySchemaColumnOptions>;
type ForeignKey = NonNullable<EntitySchemaOptions<object>['foreignKeys']>[number];

const id: EntitySchemaColumnOptions = { type: 'uuid', primary: true, generated: 'uuid' };
const uuid: EntitySchemaColumnOptions = { type: 'uuid' };
const text: EntitySchemaColumnOptions = { type: 'text' };
const date: EntitySchemaColumnOptions = { type: 'date' };
const timestamp: EntitySchemaColumnOptions = { type: 'timestamptz' };
const json: EntitySchemaColumnOptions = { type: 'jsonb' };
const nullable = (column: EntitySchemaColumnOptions) => ({ ...column, nullable: true });
const decimal = (precision: number, scale: number): EntitySchemaColumnOptions => ({ type: 'numeric', precision, scale });
const enumeration = (enumName: string, values: string[], defaultValue?: string): EntitySchemaColumnOptions =>
  ({ type: 'enum', enumName, enum: values, default: defaultValue });

const workStatus = enumeration('work_status', ['planned', 'in_progress', 'completed', 'cancelled'], 'planned');
const aiStatus = enumeration('ai_status', ['queued', 'completed', 'failed'], 'queued');
const active: EntitySchemaColumnOptions = { type: 'boolean', default: true };
const window: Columns = { starts_at: timestamp, ends_at: timestamp };
const dates: Columns = { starts_on: date, ends_on: date };

function reference(target: string, columnNames: string[], referencedColumnNames: string[], onDelete?: 'CASCADE'): ForeignKey {
  return { target, columnNames, referencedColumnNames, onDelete };
}

function farmReference(target: string, column: string): ForeignKey {
  return reference(target, ['farm_id', column], ['farm_id', 'id']);
}

const farm = reference('farms', ['farm_id'], ['id']);
const cycleOnField = reference('crop_cycles', ['farm_id', 'field_id', 'cycle_id'], ['farm_id', 'field_id', 'id']);

function entity(name: string, columns: Columns, foreignKeys: ForeignKey[] = [], timestamps = true) {
  return new EntitySchema({
    name,
    schema: 'agripak',
    columns: {
      id,
      ...columns,
      ...(timestamps ? {
        created_at: { ...timestamp, createDate: true },
        updated_at: { ...timestamp, updateDate: true },
      } : {}),
    },
    foreignKeys,
  });
}

export const entities = [
  // The external auth.users FK is managed exclusively by the SQL migration.
  entity('user_profiles', { id: { ...uuid, primary: true }, display_name: text }),
  entity('farms', { name: text, district: text, province: text, timezone: { ...text, default: 'Asia/Karachi' } }),
  new EntitySchema({
    name: 'farm_memberships',
    schema: 'agripak',
    columns: {
      farm_id: { ...uuid, primary: true },
      user_id: { ...uuid, primary: true },
      role: enumeration('farm_role', ['owner', 'manager', 'worker', 'viewer','accountant','supervisor']),
      created_at: { ...timestamp, createDate: true },
      updated_at: { ...timestamp, updateDate: true },
    },
    foreignKeys: [farm, reference('user_profiles', ['user_id'], ['id'], 'CASCADE')],
  }),
  entity('fields', { farm_id: uuid, name: text, area_ha: decimal(12, 4), soil_notes: nullable(text), boundary_geojson: nullable(json) }, [farm]),
  entity('crop_types', { code: text, name: text, farm_id: nullable(uuid) }, [farm]),
  entity('growing_seasons', { farm_id: uuid, name: text, season_kind: nullable(text), ...dates }, [farm]),
  entity('crop_cycles', {
    farm_id: uuid, field_id: uuid, season_id: uuid, crop_type_id: uuid, variety: nullable(text), ...dates, status: workStatus, lifecycle_stage: nullable(text),
  }, [farmReference('fields', 'field_id'), farmReference('growing_seasons', 'season_id'), reference('crop_types', ['crop_type_id'], ['id'])]),
  entity('activities', {
    farm_id: uuid, field_id: uuid, cycle_id: nullable(uuid), ...window, status: workStatus,
    kind: enumeration('activity_kind', ['irrigation', 'fertilizer', 'pesticide', 'planting', 'scouting', 'harvest', 'other']),
    completed_at: nullable(timestamp), notes: nullable(text), quantity: nullable(decimal(16, 4)), unit: nullable(text),
  }, [farmReference('fields', 'field_id'), cycleOnField]),
  entity('equipment', { farm_id: uuid, asset_code: text, name: text, active, machinery_type: text, condition: text, maintenance_status: text, details: json }, [farm]),
  entity('equipment_allocations', {
    farm_id: uuid, equipment_id: uuid, activity_id: nullable(uuid), field_id: nullable(uuid), ...window, status: workStatus,
  }, [farmReference('equipment', 'equipment_id'), farmReference('activities', 'activity_id'), farmReference('fields', 'field_id')]),
  entity('workers', { farm_id: uuid, worker_code: text, display_name: text, contact_phone: nullable(text), specialization: nullable(text), active, details: json }, [farm]),
  entity('worker_assignments', {
    farm_id: uuid, worker_id: uuid, activity_id: nullable(uuid), field_id: nullable(uuid), ...window, duty: text, status: workStatus,
  }, [farmReference('workers', 'worker_id'), farmReference('activities', 'activity_id'), farmReference('fields', 'field_id')]),
  entity('inventory_items', {
    farm_id: uuid, sku: text, name: text, kind: enumeration('inventory_kind', ['seed', 'fertilizer', 'pesticide', 'other','fuel','spare_parts','irrigation_supply']), unit: text, minimum_stock: decimal(16, 4),
  }, [farm]),
  entity('inventory_transactions', {
    farm_id: uuid, item_id: uuid, activity_id: nullable(uuid), direction: enumeration('stock_direction', ['in', 'out']),
    quantity: decimal(16, 4), occurred_at: timestamp, notes: nullable(text), unit_cost: nullable(decimal(16, 4)), request_id: nullable(uuid),
    supplier: nullable(text), purchase_date: nullable(date), value_delta: nullable(decimal(30,10)),
  }, [farmReference('inventory_items', 'item_id'), farmReference('activities', 'activity_id')]),
  entity('harvest_records', {
    farm_id: uuid, cycle_id: uuid, harvested_on: date, quantity_kg: decimal(16, 4), quality_grade: nullable(text), notes: nullable(text),
    code: text, unit: text, loss_kg: decimal(16,4), storage: nullable(text), acres: nullable(decimal(16,6)),
  }, [farmReference('crop_cycles', 'cycle_id')]),
  entity('resource_requests', {
    farm_id: uuid, code: text, created_by: uuid, title: text, field_id: nullable(uuid), activity_id: nullable(uuid),
    requested_on: date, ...window, priority: text, description: text, status: text, history: json,
  }, [farm, reference('user_profiles', ['created_by'], ['id']), farmReference('fields','field_id'), farmReference('activities','activity_id')]),
  entity('resource_request_items', {
    farm_id: uuid, request_id: uuid, item_id: nullable(uuid), kind: text, category: text, name: text, unit: text,
    quantity: decimal(16,4), rental_days: nullable({type:'integer'}), unit_estimate: nullable(decimal(16,4)),
    estimate_source: text, fulfilled: decimal(16,4), actual_cost: decimal(30,10), fulfillment: json,
  }, [farmReference('resource_requests','request_id'), farmReference('inventory_items','item_id')]),
  entity('financial_transactions', {
    farm_id: uuid, activity_id: nullable(uuid), direction: enumeration('finance_direction', ['income', 'expense']), category: text,
    amount: decimal(18, 2), currency: { type: 'char', length: 3, default: 'PKR' }, occurred_on: date, notes: nullable(text),
    code: text, field_id: nullable(uuid), cycle_id: nullable(uuid), sale_id: nullable(uuid), budget_id: nullable(uuid), payment_status: text,
  }, [farm, farmReference('activities', 'activity_id'), farmReference('fields','field_id'), farmReference('crop_cycles','cycle_id'),
    farmReference('harvest_sales','sale_id'),farmReference('farm_budgets','budget_id')]),
  entity('harvest_sales', {
    farm_id: uuid, harvest_id: uuid, buyer: text, sold_on: date, quantity_kg: decimal(16,4), unit: text,
    unit_price: decimal(16,4), amount: decimal(18,2), payment_status: text,
  }, [farmReference('harvest_records','harvest_id')], false),
  entity('farm_budgets', {
    farm_id: uuid, field_id: nullable(uuid), request_id: nullable(uuid), purpose: text, requested_on: date, amount: decimal(18,2),
    approved: decimal(18,2), disbursed: decimal(18,2), status: text, history: json,
  }, [farm,farmReference('fields','field_id'),farmReference('resource_requests','request_id')], false),
  entity('farm_loans', {
    farm_id: uuid, code: text, lender: text, purpose: text, borrowed_on: date, principal: decimal(18,2),
    annual_rate: decimal(8,4), terms: {type:'integer'},
  }, [farm], false),
  entity('loan_installments', {
    farm_id: uuid, loan_id: uuid, due_on: date, principal: decimal(18,2), interest: decimal(18,2),
  }, [farmReference('farm_loans','loan_id')], false),
  entity('loan_payments', {
    farm_id: uuid, installment_id: uuid, paid_on: date, principal: decimal(18,2), interest: decimal(18,2),
  }, [farmReference('loan_installments','installment_id')], false),
  entity('weather_records', {
    farm_id: uuid, provider: text, observed_at: timestamp, temperature_c: nullable(decimal(5, 2)), humidity_pct: nullable(decimal(5, 2)),
    precipitation_mm: nullable(decimal(10, 2)), wind_kph: nullable(decimal(7, 2)),
    location_key: nullable(text), snapshot: nullable(json), resolved_location: nullable(json),
  }, [farm]),
  entity('notifications', {
    farm_id: uuid, recipient_user_id: uuid, kind: text, title: text, body: text, read_at: nullable(timestamp), activity_id: nullable(uuid), event_key: nullable(text),
  }, [reference('farm_memberships', ['farm_id', 'recipient_user_id'], ['farm_id', 'user_id'], 'CASCADE')]),
  entity('ai_conversations', { owner_id: uuid, farm_id: nullable(uuid), title: text, page: text },
    [reference('user_profiles',['owner_id'],['id'],'CASCADE'),reference('farms',['farm_id'],['id'],'CASCADE')]),
  entity('ai_messages', { conversation_id: uuid, position: {type:'bigint'}, role:text,content:text,reply_to:nullable(uuid),grounding:nullable(json) },
    [reference('ai_conversations',['conversation_id'],['id'],'CASCADE'),reference('ai_messages',['reply_to'],['id'],'CASCADE')]),
  entity('ai_disease_analyses', {
    farm_id: uuid, field_id: uuid, cycle_id: nullable(uuid), image_object_key: nullable(text), provider: text, model: text, result: nullable(json),
    status: aiStatus, diagnosis: nullable(text), confidence: nullable(decimal(5, 4)),
  }, [farmReference('fields', 'field_id'), cycleOnField]),
  entity('ai_yield_predictions', {
    farm_id: uuid, cycle_id: uuid, provider: text, model: text, status: aiStatus, input_snapshot: json, estimated_yield_kg: nullable(decimal(16, 4)),
  }, [farmReference('crop_cycles', 'cycle_id')]),
];
