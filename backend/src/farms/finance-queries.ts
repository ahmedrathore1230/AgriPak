
import type { EntityManager } from 'typeorm';
import type { FinanceFilter } from './production-finance.dto.js';

export function loanBook(db:EntityManager,farms:string[]) {
  return db.query(`SELECT l.id,l.code,l.lender,l.purpose,f.name AS farm,l.borrowed_on::text AS date,l.principal::float8,l.annual_rate::float8 AS rate,l.terms,
    coalesce(s.principal,0)::float8 AS outstanding,coalesce(s.overdue,0)::float8 AS overdue,s.installments
    FROM agripak.farm_loans l JOIN agripak.farms f ON f.id=l.farm_id CROSS JOIN LATERAL (
      SELECT sum(i.principal-p.principal) AS principal,
        sum(i.principal+i.interest-p.principal-p.interest) FILTER(WHERE i.due_on<current_date) AS overdue,
        jsonb_agg(jsonb_build_object('id',i.id,'date',i.due_on,'principal',i.principal-p.principal,'interest',i.interest-p.interest,'payments',p.rows)
          ORDER BY i.due_on) AS installments
      FROM agripak.loan_installments i CROSS JOIN LATERAL (
        SELECT coalesce(sum(principal),0) AS principal,coalesce(sum(interest),0) AS interest,
          coalesce(jsonb_agg(jsonb_build_object('date',paid_on,'principal',principal,'interest',interest) ORDER BY paid_on,id),'[]') AS rows
        FROM agripak.loan_payments WHERE (farm_id,installment_id)=(i.farm_id,i.id)) p
      WHERE (i.farm_id,i.loan_id)=(l.farm_id,l.id)
    ) s WHERE l.farm_id=ANY($1::uuid[]) ORDER BY l.borrowed_on DESC,l.id`,[farms]);
}

const ledger = `
WITH fulfilled AS (
  SELECT r.farm_id,r.field_id,a.cycle_id,r.code,i.kind,entry
  FROM agripak.resource_requests r JOIN agripak.resource_request_items i ON (i.farm_id,i.request_id)=(r.farm_id,r.id)
  CROSS JOIN LATERAL jsonb_array_elements(i.fulfillment) entry
  LEFT JOIN agripak.activities a ON (a.farm_id,a.id)=(r.farm_id,r.activity_id)
  WHERE r.farm_id=ANY($1::uuid[])
), entries AS (
  SELECT t.id::text,t.farm_id,t.code,t.occurred_on AS day,t.direction::text,t.category,t.amount,
    t.payment_status AS payment,t.notes,coalesce(t.field_id,a.field_id) AS field_id,coalesce(t.cycle_id,a.cycle_id) AS cycle_id,
    'operating' AS bucket,true AS posted
  FROM agripak.financial_transactions t LEFT JOIN agripak.activities a ON (a.farm_id,a.id)=(t.farm_id,t.activity_id)
  WHERE t.farm_id=ANY($1::uuid[]) AND t.currency='PKR'
  UNION ALL SELECT t.id::text,t.farm_id,'STOCK',t.occurred_at::date,'expense',
    CASE WHEN t.direction='in' THEN 'Inventory purchases' ELSE 'Inventory consumption' END,
    CASE WHEN t.direction='in' THEN t.quantity*t.unit_cost ELSE
      coalesce((request.entry->>'cost')::numeric,-t.value_delta,t.quantity*t.unit_cost) END,
    CASE WHEN t.direction='in' THEN 'recorded' ELSE 'noncash' END,t.notes,coalesce(a.field_id,request.field_id),coalesce(a.cycle_id,request.cycle_id),
    CASE WHEN t.direction='in' THEN 'inventory purchase' ELSE 'operating' END,false
  FROM agripak.inventory_transactions t LEFT JOIN agripak.activities a ON (a.farm_id,a.id)=(t.farm_id,t.activity_id)
  LEFT JOIN fulfilled request ON request.farm_id=t.farm_id AND request.kind='supplies' AND (request.entry->'refs') ? t.id::text
  WHERE t.farm_id=ANY($1::uuid[])
  UNION ALL SELECT entry->>'operationId',farm_id,code,(entry->>'at')::timestamptz::date,'expense',
    'Equipment fulfillment',(entry->>'cost')::numeric,'recorded','Actual resource request cost',field_id,cycle_id,'operating',false
  FROM fulfilled WHERE kind='equipment'
  UNION ALL SELECT id::text,farm_id,asset_code,(details->>'maintenanceDate')::date,'expense','Equipment maintenance',
    (details->>'maintenanceCost')::numeric,'recorded',name,NULL,NULL,'operating',false
  FROM agripak.equipment WHERE farm_id=ANY($1::uuid[]) AND details ? 'maintenanceDate' AND details ? 'maintenanceCost'
  UNION ALL SELECT id::text,farm_id,code,borrowed_on,'income','Loan proceeds',principal,'financing',purpose,NULL,NULL,'financing',false
  FROM agripak.farm_loans WHERE farm_id=ANY($1::uuid[])
  UNION ALL SELECT id::text,farm_id,'LOAN',paid_on,'expense','Principal repayments',principal,'financing',NULL,NULL,NULL,'financing',false
  FROM agripak.loan_payments WHERE farm_id=ANY($1::uuid[]) AND principal>0
  UNION ALL SELECT id::text||'-interest',farm_id,'LOAN',paid_on,'expense','Loan interest',interest,'paid',NULL,NULL,NULL,'interest',false
  FROM agripak.loan_payments WHERE farm_id=ANY($1::uuid[]) AND interest>0
)
SELECT x.id,x.code,x.day::text AS date,x.direction,x.category,x.amount::float8,x.payment,x.notes,x.bucket,x.posted,
  x.farm_id AS "farmId",f.name AS farm,x.field_id AS "fieldId",p.name AS field,ct.name AS crop,stock.kind::text AS "inventoryKind"
FROM entries x JOIN agripak.farms f ON f.id=x.farm_id
LEFT JOIN agripak.fields p ON (p.farm_id,p.id)=(x.farm_id,x.field_id)
LEFT JOIN agripak.crop_cycles c ON (c.farm_id,c.id)=(x.farm_id,x.cycle_id)
LEFT JOIN agripak.crop_types ct ON ct.id=c.crop_type_id
LEFT JOIN agripak.inventory_transactions movement ON movement.farm_id=x.farm_id AND movement.id=(CASE WHEN x.code='STOCK' THEN x.id::uuid END)
LEFT JOIN agripak.inventory_items stock ON (stock.farm_id,stock.id)=(movement.farm_id,movement.item_id)
WHERE ($2::date IS NULL OR x.day>=$2) AND ($3::date IS NULL OR x.day<=$3)
  AND ($4::uuid IS NULL OR x.field_id=$4) AND ($5::uuid IS NULL OR c.season_id=$5)
ORDER BY x.day DESC,x.id`;

export async function financeSnapshot(db:EntityManager,farms:string[],filter:FinanceFilter) {
  const rows = await db.query(ledger,[farms,filter.from ?? null,filter.to ?? null,filter.fieldId ?? null,filter.seasonId ?? null]);
  const budgets = await db.query(`SELECT b.id,b.purpose,b.amount::float8,b.approved::float8,b.disbursed::float8,b.status,b.history,r.code AS request,
    b.field_id AS "fieldId",f.name AS farm,coalesce(u.cost,0)::float8 AS utilized,
    (b.disbursed-coalesce(u.cost,0))::float8 AS remaining
    FROM agripak.farm_budgets b JOIN agripak.farms f ON f.id=b.farm_id
    LEFT JOIN agripak.resource_requests r ON (r.farm_id,r.id)=(b.farm_id,b.request_id)
    CROSS JOIN LATERAL (
      SELECT CASE WHEN r.id IS NOT NULL THEN (SELECT sum(actual_cost) FROM agripak.resource_request_items WHERE farm_id=b.farm_id AND request_id=r.id)
      ELSE (SELECT sum(amount) FROM agripak.financial_transactions WHERE farm_id=b.farm_id AND budget_id=b.id AND payment_status='paid' AND direction='expense' AND currency='PKR') END AS cost
    ) u WHERE b.farm_id=ANY($1::uuid[]) AND ($2::uuid IS NULL OR b.field_id=$2) ORDER BY b.requested_on DESC,b.id`,[farms,filter.fieldId ?? null]);
  const requests = await db.query(`SELECT r.id,r.code,r.title,r.status,r.field_id AS "fieldId",f.name AS farm,
    CASE WHEN count(*)=count(i.unit_estimate) THEN sum(i.quantity*i.unit_estimate*coalesce(i.rental_days,1))::float8 END AS estimate,
    coalesce(sum(i.actual_cost),0)::float8 AS actual,exists(SELECT FROM agripak.farm_budgets b WHERE b.farm_id=r.farm_id AND b.request_id=r.id) AS funded
    FROM agripak.resource_requests r JOIN agripak.farms f ON f.id=r.farm_id
    JOIN agripak.resource_request_items i ON (i.farm_id,i.request_id)=(r.farm_id,r.id)
    WHERE r.farm_id=ANY($1::uuid[]) AND ($2::uuid IS NULL OR r.field_id=$2) GROUP BY r.id,f.name ORDER BY r.created_at DESC`,[farms,filter.fieldId ?? null]);
  const equipment = await db.query(`SELECT coalesce(details->>'category',machinery_type) AS name,
    sum(CASE WHEN details->>'ownership'='Owned' THEN (details->>'purchasePrice')::numeric ELSE 0 END)::float8 AS owned,
    sum(coalesce((details->>'rentalCost')::numeric,0))::float8 AS rental,
    sum(coalesce((details->>'maintenanceCost')::numeric,0))::float8 AS maintenance
    FROM agripak.equipment WHERE farm_id=ANY($1::uuid[]) GROUP BY 1`,[farms]);
  const inventory = await db.query(`SELECT kind::text AS name,sum(agripak.stock_value(farm_id,id))::float8 AS value
    FROM agripak.inventory_items WHERE farm_id=ANY($1::uuid[]) GROUP BY 1`,[farms]);
  const workforce = await db.query(`SELECT coalesce(specialization,'Unspecified') AS name,count(*)::int AS count,
    coalesce(sum((details->>'compensation')::numeric * CASE details->>'frequency' WHEN 'Daily' THEN 26 WHEN 'Weekly' THEN 52.0/12 ELSE 1 END)
      FILTER(WHERE active),0)::float8 AS payroll FROM agripak.workers WHERE farm_id=ANY($1::uuid[]) GROUP BY 1`,[farms]);
  const production = await db.query(`SELECT ct.name AS crop,f.name AS field,g.name AS farm,h.harvested_on::text AS date,
    (h.quantity_kg-h.loss_kg)::float8 AS kg,((h.quantity_kg-h.loss_kg)/coalesce(h.acres,f.area_ha*2.4710538147))::float8 AS yield
    FROM agripak.harvest_records h JOIN agripak.crop_cycles c ON (c.farm_id,c.id)=(h.farm_id,h.cycle_id)
    JOIN agripak.fields f ON (f.farm_id,f.id)=(c.farm_id,c.field_id) JOIN agripak.crop_types ct ON ct.id=c.crop_type_id
    JOIN agripak.farms g ON g.id=h.farm_id WHERE h.farm_id=ANY($1::uuid[])
      AND ($2::date IS NULL OR h.harvested_on>=$2) AND ($3::date IS NULL OR h.harvested_on<=$3)
      AND ($4::uuid IS NULL OR c.field_id=$4) AND ($5::uuid IS NULL OR c.season_id=$5)`,
    [farms,filter.from ?? null,filter.to ?? null,filter.fieldId ?? null,filter.seasonId ?? null]);
  return {rows,budgets,requests,equipment,inventory,workforce,production,loans:await loanBook(db,farms)};
}

export async function fieldResources(db:EntityManager,farm:string,field:string) {
  const [details] = await db.query(`SELECT f.name,(f.area_ha*2.4710538147)::float8 AS acres,
    ARRAY(SELECT ct.name FROM agripak.crop_cycles c JOIN agripak.crop_types ct ON ct.id=c.crop_type_id
      WHERE (c.farm_id,c.field_id)=(f.farm_id,f.id) AND c.status='in_progress') AS crops,
    ARRAY(SELECT DISTINCT w.display_name FROM agripak.worker_assignments b JOIN agripak.workers w ON (w.farm_id,w.id)=(b.farm_id,b.worker_id)
      LEFT JOIN agripak.activities a ON (a.farm_id,a.id)=(b.farm_id,b.activity_id)
      WHERE b.farm_id=f.farm_id AND coalesce(a.field_id,b.field_id)=f.id AND b.status IN ('planned','in_progress')) AS workers,
    ARRAY(SELECT DISTINCT e.name FROM agripak.equipment_allocations b JOIN agripak.equipment e ON (e.farm_id,e.id)=(b.farm_id,b.equipment_id)
      LEFT JOIN agripak.activities a ON (a.farm_id,a.id)=(b.farm_id,b.activity_id)
      WHERE b.farm_id=f.farm_id AND coalesce(a.field_id,b.field_id)=f.id AND b.status IN ('planned','in_progress')) AS equipment,
    ARRAY(SELECT a.kind::text || ' · ' || a.starts_at::date FROM agripak.activities a
      WHERE (a.farm_id,a.field_id)=(f.farm_id,f.id) AND a.status IN ('planned','in_progress') ORDER BY a.starts_at) AS activities,
    ARRAY(SELECT r.code || ' · ' || r.title FROM agripak.resource_requests r
      WHERE (r.farm_id,r.field_id)=(f.farm_id,f.id) ORDER BY r.created_at DESC) AS requests
    FROM agripak.fields f WHERE f.farm_id=$1 AND f.id=$2`,[farm,field]);
  return details;
}
