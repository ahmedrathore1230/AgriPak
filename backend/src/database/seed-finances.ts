
import { createHash } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { createDataSource, DatabaseConfigurationError, safeDatabaseError } from './data-source.js';
import type { ApplicationDatabase } from './database.module.js';
import { FarmAccess } from '../farms/farm-access.js';
import { ProductionFinanceService } from '../farms/production-finance.service.js';
import { ResourcesService } from '../farms/resources.service.js';
import { RequestsService } from '../farms/requests.service.js';

const buyers = ['Chenab Grain Cooperative','Multan Field Produce','Sahiwal Milling Collective','Ravi Harvest Exchange'];
const lenders = ['Chenab Growers Credit','Mehr Agriculture Finance','Punjab Field Cooperative','Sutlej Farm Credit'];
function uuid(key:string) {
  const hex = createHash('sha256').update('agripak-phase-8/'+key).digest('hex');
  return hex.slice(0,8)+'-'+hex.slice(8,12)+'-8'+hex.slice(13,16)+'-8'+hex.slice(17,20)+'-'+hex.slice(20,32);
}
async function seedFarm(db:EntityManager,owner:string,farm:string,index:number) {
  const database = {run:(work:(manager:EntityManager)=>Promise<unknown>)=>work(db)} as unknown as ApplicationDatabase;
  const access = new FarmAccess();
  const finance = new ProductionFinanceService(database,access);
  const requests = new RequestsService(database,access,new ResourcesService(database,access));
  const user = {id:owner,email:'demo@example.invalid',initialName:'Demo owner'};
  const [already] = await db.query("SELECT record_counts->'phase8' AS saved FROM agripak.resource_demo_seeds WHERE farm_id=$1 FOR UPDATE",[farm]);
  if (already.saved) return verify(db,farm,already.saved);
  const cycles = await db.query(`SELECT c.id,c.field_id,least(c.ends_on,current_date-8)::text AS day FROM agripak.crop_cycles c
    WHERE c.farm_id=$1 AND c.status<>'cancelled' AND c.starts_on<=current_date-8 ORDER BY c.ends_on DESC,c.id LIMIT 2`,[farm]);
  if (!cycles.length) {
    let [candidate] = await db.query(`SELECT f.id AS field_id,make_date(y,11,1)::text AS start,make_date(y+1,4,15)::text AS day,
      (SELECT id FROM agripak.crop_types WHERE farm_id=f.farm_id OR farm_id IS NULL ORDER BY (lower(name)='wheat') DESC,id LIMIT 1) AS crop
      FROM agripak.fields f CROSS JOIN generate_series(2018,2024) y WHERE f.farm_id=$1 AND NOT EXISTS (
        SELECT FROM agripak.crop_cycles c WHERE c.farm_id=f.farm_id AND c.field_id=f.id AND c.status<>'cancelled'
          AND daterange(c.starts_on,c.ends_on,'[]') && daterange(make_date(y,11,1),make_date(y+1,4,15),'[]'))
      ORDER BY y DESC,f.id LIMIT 1`,[farm]);
    if (!candidate) {
      const [field] = await db.query(`INSERT INTO agripak.fields(farm_id,name,area_ha,soil_notes)
        VALUES($1,'Demonstration harvest plot',$2,'Synthetic production history. No geographic claim.') RETURNING id`,[farm,2.5+index*.4]);
      candidate = {field_id:field.id,start:'2024-11-01',day:'2025-04-15'};
    }
    if (!candidate.crop) {
      const [existing] = await db.query(`SELECT id FROM agripak.crop_types WHERE (farm_id=$1 OR farm_id IS NULL)
        ORDER BY (lower(name)='wheat') DESC,id LIMIT 1`,[farm]);
      const crop = existing ?? (await db.query(`INSERT INTO agripak.crop_types(farm_id,name)
        VALUES($1,'Wheat (demo harvest)') RETURNING id`,[farm]))[0];
      candidate.crop = crop.id;
    }
    const [season] = await db.query(`INSERT INTO agripak.growing_seasons(farm_id,name,season_kind,starts_on,ends_on)
      VALUES($1,'Demo finance historical Rabi','rabi',$2,$3) RETURNING id`,[farm,candidate.start,candidate.day]);
    const [cycle] = await db.query(`INSERT INTO agripak.crop_cycles(farm_id,field_id,season_id,crop_type_id,starts_on,ends_on,status,lifecycle_stage)
      VALUES($1,$2,$3,$4,$5,$6,'completed','harvested') RETURNING id`,[farm,candidate.field_id,season.id,candidate.crop,candidate.start,candidate.day]);
    cycles.push({...candidate,id:cycle.id});
  }
  const markers: Record<string,string[]> = {harvest_records:[],harvest_sales:[],farm_budgets:[],resource_requests:[],financial_transactions:[],farm_loans:[],loan_payments:[]};
  const [dates] = await db.query(`SELECT (current_date-4)::text AS sale,(current_date-5)::text AS cost,(current_date-150)::text AS loan,
    (current_date-15)::text AS payment,current_date::text AS requested,
    (current_date+3)::text||'T07:00:00+05:00' AS starts,(current_date+3)::text||'T15:00:00+05:00' AS ends`);
  for (const [n,cycle] of cycles.entries()) {
    const harvest = await finance.harvest(user,farm,{cycleId:cycle.id,date:cycle.day,quantity:60+index*12+n*8,unit:'maund',loss:1+n,
      quality:n?'Commercial grade':'Grade A',storage:'Demonstration grain store',notes:'AgriPak demo harvest'});
    markers.harvest_records.push(harvest.id);
    for (const [saleIndex,quantity] of [18,12].entries()) {
      const sale = await finance.sale(user,farm,harvest.id,{operationId:uuid(farm+'/'+n+'/'+saleIndex),date:dates.sale,
        buyer:buyers[(index+saleIndex)%buyers.length]+' (fictional demo)',unit:'maund',quantity,price:3550+index*175+n*125,
        payment:saleIndex?'unpaid':'paid'});
      markers.harvest_sales.push(sale.id);
      const [posting] = await db.query('SELECT id FROM agripak.financial_transactions WHERE farm_id=$1 AND sale_id=$2',[farm,sale.id]);
      markers.financial_transactions.push(posting.id);
    }
  }
  const catalog = await requests.catalog(user,farm);
  const supply = catalog.supplies.find((item:{price:number|null})=>item.price!=null && item.price>0);
  if (!supply) throw new DatabaseConfigurationError('A designated demo farm has no priced consumable.');
  const request = await requests.save(user,farm,{title:['Demo wheat handling supplies','Demo irrigation upkeep','Demo planting materials','Demo field servicing'][index%4],
    fieldId:cycles[0].field_id,requestedOn:dates.requested,startsAt:dates.starts,endsAt:dates.ends,priority:index%2?'normal':'high',
    description:'AgriPak demonstration request. No stock issued.',items:[{
      kind:'supplies',itemId:supply.id,name:supply.name,category:supply.category,quantity:3+index,
    }]});
  markers.resource_requests.push(request.id);
  await requests.action(user,farm,request.id,{action:'submit'});
  await requests.action(user,farm,request.id,{action:'approve'});
  const requestBudget = await finance.budget(user,farm,{purpose:'Demo resource request allocation',amount:Math.ceil(supply.price*(3+index)),requestId:request.id});
  markers.farm_budgets.push(requestBudget.id);
  await finance.budgetAction(user,farm,requestBudget.id,{action:'approve'});
  await finance.budgetAction(user,farm,requestBudget.id,{action:'disburse',amount:Math.ceil(supply.price*(3+index))});
  const labor = await finance.budget(user,farm,{purpose:'Demo harvest handling and grading',amount:45000+index*8000,fieldId:cycles[0].field_id});
  markers.farm_budgets.push(labor.id);
  await finance.budgetAction(user,farm,labor.id,{action:'approve',amount:42000+index*8000});
  await finance.budgetAction(user,farm,labor.id,{action:'disburse',amount:32000+index*5000});
  const expense = await finance.transaction(user,farm,{date:dates.cost,amount:15500+index*3700,category:'Contract grading and bagging',direction:'expense',
    payment:'paid',cycleId:cycles[0].id,budgetId:labor.id,description:'AgriPak demo contractor expense'});
  markers.financial_transactions.push(expense.id);
  const loan = await finance.loan(user,farm,{lender:lenders[index%4]+' (fictional demo)',purpose:'Demonstration seasonal working capital',
    date:dates.loan,principal:240000+index*45000,rate:10+index,months:6+index});
  markers.farm_loans.push(loan.id);
  const schedule = (await finance.loans(user,farm)).find((item:{id:string})=>item.id===loan.id).installments;
  for (const [n,installment] of schedule.slice(0,2).entries()) {
    const payment = await finance.payment(user,farm,installment.id,{operationId:uuid(farm+'/repayment/'+n),date:dates.payment,
      principal:installment.principal,interest:installment.interest});
    markers.loan_payments.push(payment.id);
  }
  await db.query("UPDATE agripak.resource_demo_seeds SET record_counts=jsonb_set(record_counts,'{phase8}',$2::jsonb) WHERE farm_id=$1",[farm,JSON.stringify(markers)]);
  return verify(db,farm,markers);
}

const tables = ['harvest_records','harvest_sales','farm_budgets','resource_requests','financial_transactions','farm_loans','loan_payments'] as const;
async function verify(db:EntityManager,farm:string,markers:Record<string,string[]>) {
  const counts: Record<string,number> = {};
  for (const name of tables) {
    const [row] = await db.query(`SELECT count(*)::int AS total FROM agripak.${name} WHERE farm_id=$1 AND id=ANY($2::uuid[])`,[farm,markers[name]]);
    counts[name]=row.total;
  }
  return counts;
}

async function main() {
  if (process.env.NODE_ENV!=='development') throw new DatabaseConfigurationError('Finance demonstration seeding requires NODE_ENV=development.');
  const owner = process.env.DEMO_OWNER_ID?.trim();
  if (!owner || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(owner)) throw new DatabaseConfigurationError('Set DEMO_OWNER_ID to the designated confirmed demo owner UUID.');
  const source = await createDataSource().initialize();
  try {
    const results = await source.transaction(async db=>{
      const farms:{id:string;name:string}[] = await db.query(`SELECT f.id,f.name FROM agripak.farms f
        JOIN agripak.farm_memberships m ON m.farm_id=f.id JOIN agripak.resource_demo_seeds s ON s.farm_id=f.id
        WHERE m.user_id=$1 AND m.role='owner' AND EXISTS(SELECT FROM auth.users WHERE id=$1 AND email_confirmed_at IS NOT NULL)
        ORDER BY f.id FOR SHARE OF f,m`,[owner]);
      if (!farms.length) throw new DatabaseConfigurationError('No farms eligible for the extended demonstration seed.');
      const rows = [];
      for (const [index,farm] of farms.entries()) rows.push({farm:farm.name,...await seedFarm(db,owner,farm.id,index)});
      return rows;
    });
    console.table(results);
  } finally { await source.destroy(); }
}
void main().catch(error=>{
  console.error(error instanceof DatabaseConfigurationError?safeDatabaseError(error):'Finance seed rolled back. '+(error?.response?.message ?? safeDatabaseError(error)));
  process.exitCode=1;
});
