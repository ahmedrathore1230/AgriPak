
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { EntityManager } from 'typeorm';
import { createDataSource, DatabaseConfigurationError, safeDatabaseError } from './data-source.js';

const names = ['Adeel Rafiq','Nadia Ilyas','Hamza Nadeem','Sana Akram','Bilal Tahir','Hina Saleem','Zain Arshad','Ayesha Imran','Usman Asif','Maryam Nawazish'];
const familyNames = ['Qureshi','Malik','Sheikh','Awan','Javed','Ansari','Rana','Khokhar','Bhatti','Gill','Mirza','Chaudhry'];
const machines = [
  ['Massey Ferguson 385 tractor','Machinery','Heavy Machinery','Millat Tractors',3800000],
  ['New Holland 640 tractor','Machinery','Heavy Machinery','Al-Ghazi Tractors',3520000],
  ['Wheat combine','Machinery','Heavy Machinery','CLAAS',12500000],
  ['Two-wheel tiller','Machinery','Light Machinery','Honda',245000],
  ['Rotary cultivator','Machinery','Light Machinery','Millat',180000],
  ['Maize sheller','Machinery','Light Machinery','Agro Asia',165000],
  ['Seed drill','Machinery','Light Machinery','Barkat',148000],
  ['Chaff cutter','Machinery','Light Machinery','Agro Asia',115000],
  ['Pruning shears','Tools','Manual Tools','Bahco',4500],
  ['Steel hoe','Tools','Manual Tools','Local fabrication',2200],
  ['Seed dibbler','Tools','Manual Tools','Local fabrication',4200],
  ['Brush cutter','Tools','Powered Tools','STIHL',67500],
  ['Knapsack sprayer','Tools','Powered Tools','Honda',48500],
  ['Portable drill','Tools','Powered Tools','Bosch',26500],
] as const;
const supplies = [
  ['Wheat seed','seed','kg',120],['Hybrid maize seed','seed','kg',925],['Paddy seed','seed','kg',180],
  ['Cotton seed','seed','kg',820],['Urea','fertilizer','kg',99],['DAP','fertilizer','kg',282],
  ['Sulfate of potash','fertilizer','kg',220],['Zinc sulfate','fertilizer','kg',390],
  ['Neem crop spray','pesticide','l',1650],['Bt crop spray','pesticide','l',2800],
  ['Diesel','fuel','l',263],['Engine oil','fuel','l',890],['Oil filter','spare_parts','count',1950],
  ['Drive belt','spare_parts','count',1490],['Drip connectors','irrigation_supply','count',42],
  ['Harvest bags','other','count',68],
] as const;
const tables = ['workers','equipment','inventory_items','inventory_transactions','equipment_allocations','worker_assignments'] as const;
type Table = typeof tables[number];

function seedId(farm: string, table: Table, index: number) {
  const hash = createHash('sha256').update(`agripak-resource-demo-v1/${farm}/${table}/${index}`).digest('hex');
  return `${hash.slice(0,8)}-${hash.slice(8,12)}-8${hash.slice(13,16)}-8${hash.slice(17,20)}-${hash.slice(20,32)}`;
}

function identity(slot: number, index: number) {
  const number = slot * names.length + index;
  return {
    name: names[index] + ' ' + familyNames[slot % familyNames.length] +
      (slot >= familyNames.length ? ' ' + familyNames[Math.floor(slot / familyNames.length) - 1] : ''),
    phone: '00000-' + (3000000 + number),
    cnic: '00000-' + (4000000 + number) + '-0',
    email: 'agripak.worker' + (number + 1) + '@example.invalid',
    emergencyPhone: '00000-' + (5000000 + number),
    address: 'Synthetic demo address, plot ' + (number + 1),
  };
}

async function repairLegacy(db: EntityManager, farm: string, slot: number) {
  let workers = 0, equipment = 0;
  for (const [index,name] of names.entries()) {
    const next = identity(slot,index);
    const [result] = await db.query(`WITH repaired AS (
      UPDATE agripak.workers SET
        display_name=CASE WHEN display_name=$3 THEN $4 ELSE display_name END,
        contact_phone=CASE WHEN contact_phone=$5 THEN $6 ELSE contact_phone END,
        details=details || (SELECT coalesce(jsonb_object_agg(p.key,p.value),'{}'::jsonb)
          FROM jsonb_each($7::jsonb) p WHERE details->p.key = ($8::jsonb)->p.key)
      WHERE farm_id=$1 AND id=$2 AND (display_name=$3 OR contact_phone=$5 OR EXISTS
        (SELECT FROM jsonb_each($8::jsonb) old WHERE details->old.key=old.value))
      RETURNING id) SELECT count(*)::int AS count FROM repaired`,[
      farm,seedId(farm,'workers',index),name,next.name,'00000-' + (1000000+index),next.phone,
      JSON.stringify({cnic:next.cnic,email:next.email,emergencyPhone:next.emergencyPhone,address:next.address}),
      JSON.stringify({cnic:'00000-' + (1000000+index) + '-0',email:'agripak.worker' + (index+1) + '@example.invalid',
        emergencyPhone:'00000-' + (2000000+index),address:'Synthetic demo address, plot ' + (index+1)}),
    ]);
    workers += result.count;
  }
  for (const index of machines.keys()) {
    const [result] = await db.query(`WITH repaired AS (UPDATE agripak.equipment
      SET details=jsonb_set(details,'{serial}',to_jsonb($4::text))
      WHERE farm_id=$1 AND id=$2 AND details->>'serial'=$3 RETURNING id)
      SELECT count(*)::int AS count FROM repaired`,
      [farm,seedId(farm,'equipment',index),'DEMO-' + (index+100),`DEMO-${slot+1}-${index+100}`]);
    equipment += result.count;
  }
  return {workers,equipment};
}

export async function seedResources(db: EntityManager, owner: string) {
  const farms: {id:string;name:string}[] = await db.query(`SELECT f.id,f.name FROM agripak.farms f
    JOIN agripak.farm_memberships m ON m.farm_id=f.id WHERE m.user_id=$1 AND m.role='owner'
    AND EXISTS (SELECT 1 FROM auth.users WHERE id=$1 AND email_confirmed_at IS NOT NULL)
    ORDER BY f.id FOR SHARE OF f,m`,[owner]);
  const results = [];
  if (farms.length) await db.query("SELECT pg_advisory_xact_lock(hashtextextended('resource-demo-identities',0))");
  for (const {id:farm,name} of farms) {
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['resource-demo:' + farm]);
    const [seeded] = await db.query('SELECT record_counts FROM agripak.resource_demo_seeds WHERE farm_id=$1',[farm]);
    const id = (table:Table,index:number) => seedId(farm,table,index);
    const count: Record<Table,number> & {identitySlot?:number} = seeded?.record_counts ?? {
      workers:names.length,equipment:machines.length,inventory_items:supplies.length,inventory_transactions:18,
      equipment_allocations:0,worker_assignments:0,
    };
    let corrected = {workers:0,equipment:0};
    if (count.identitySlot === undefined) {
      const [next] = await db.query(`SELECT coalesce(max((record_counts->>'identitySlot')::int),-1)+1 AS slot
        FROM agripak.resource_demo_seeds`);
      if (next.slot >= familyNames.length * (familyNames.length + 1)) throw new DatabaseConfigurationError('Demo roster capacity reached.');
      count.identitySlot = next.slot;
      if (seeded) {
        corrected = await repairLegacy(db,farm,next.slot);
        await db.query('UPDATE agripak.resource_demo_seeds SET record_counts=$2::jsonb WHERE farm_id=$1',[farm,JSON.stringify(count)]);
      }
    }
    const slot = count.identitySlot!;
    if (!seeded) {
      for (const index of names.keys()) {
        const {name:worker,phone,...contact} = identity(slot,index);
        const specialization = ['Irrigation','Machinery operation','Crop scouting','Field operations'][index%4];
        const details = {fatherName:['Rafiq Ahmad','Ilyas Hussain','Nadeem Ali'][index%3],gender:index%2?'Female':'Male',
          birthDate:`199${index}-04-18`,...contact,city:['Faisalabad','Multan','Sahiwal'][index%3],
          emergencyName:'Fictional Emergency Contact ' + (slot*names.length+index+1),emergencyRelationship:'Sibling',
          joiningDate:'2025-08-01',designation:specialization + ' technician',employmentType:['Permanent','Seasonal','Contract'][index%3],
          experience:index+2,compensation:[47000,1650,10500][index%3],frequency:['Monthly','Daily','Weekly'][index%3],
          notes:'AgriPak demonstration record. All personal data is synthetic.'};
        await db.query(`INSERT INTO agripak.workers(id,farm_id,display_name,contact_phone,specialization,active,details)
          VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)`,[id('workers',index),farm,worker,phone,specialization,index!==9,JSON.stringify(details)]);
      }
      for (const [index,[machine,category,subcategory,manufacturer,price]] of machines.entries()) {
        const ownership = index===2?'Rented':index===5?'Leased':'Owned';
        const details = {category,subcategory,manufacturer,model:machine,serial:`DEMO-${slot+1}-${index+100}`,
          ownership,...(ownership==='Owned'?{purchasePrice:price,purchaseDate:'2025-09-10'}:{rentalCost:index===2?110000:29000,rentalDays:10}),
          supplier:['Faisalabad Agricultural Machinery Centre (demo)','Multan Farm Supplies (demo)'][index%2],
          maintenanceDate:'2026-10-15',nextMaintenance:'2027-02-15',maintenanceCost:750+index*450,storage:'Demo machinery shed',notes:'Demonstration asset'};
        await db.query(`INSERT INTO agripak.equipment(id,farm_id,name,machinery_type,details)
          VALUES($1,$2,$3,$4,$5::jsonb)`,[id('equipment',index),farm,machine,subcategory,JSON.stringify(details)]);
      }
      for (const [index,[supply,category,unit,cost]] of supplies.entries()) {
        const item = id('inventory_items',index);
        await db.query('INSERT INTO agripak.inventory_items(id,farm_id,name,kind,unit,minimum_stock) VALUES($1,$2,$3,$4,$5,$6)',
          [item,farm,supply,category,unit,15+index*2]);
        const day = `2026-${index%2?'11':'10'}-${String(index+4).padStart(2,'0')}`;
        await db.query(`INSERT INTO agripak.inventory_transactions(id,farm_id,item_id,direction,quantity,unit_cost,supplier,purchase_date,occurred_at,notes)
          VALUES($1,$2,$3,'in',$4,$5,$6,$7::date,$7::date,'Demonstration opening stock')`,
          [id('inventory_transactions',index),farm,item,index%5===0?8:25+index*5,cost,'Punjab Agri Supply (demo)',day]);
      }
      for (const [index,item] of [1,4].entries()) {
        await db.query(`INSERT INTO agripak.inventory_transactions(id,farm_id,item_id,direction,quantity,occurred_at,notes)
          VALUES($1,$2,$3,'out',5,'2026-12-01','Demonstration stock issued')`,[id('inventory_transactions',16+index),farm,id('inventory_items',item)]);
      }

      const targets = await db.query(`SELECT field_id,id AS activity_id,starts_at,ends_at,status FROM agripak.activities
        WHERE farm_id=$1 AND status<>'cancelled' ORDER BY starts_at LIMIT 4`,[farm]);
      await db.query('SELECT id FROM agripak.fields WHERE farm_id=$1 FOR SHARE',[farm]);
      if (!targets.length) targets.push(...await db.query(`SELECT id AS field_id,NULL::uuid AS activity_id,
        now() + interval '1 day' AS starts_at,now() + interval '1 day 2 hours' AS ends_at,'planned' AS status
        FROM agripak.fields WHERE farm_id=$1 ORDER BY id LIMIT 4`,[farm]));
      for (const [index,target] of targets.entries()) {
        for (const table of ['equipment_allocations','worker_assignments'] as const) {
          const equipment = table === 'equipment_allocations';
          await db.query(`INSERT INTO agripak.${table}(id,farm_id,${equipment?'equipment_id':'worker_id,duty'},field_id,activity_id,starts_at,ends_at,status)
            VALUES($1,$2,$3${equipment?'':",'Demo field operations'"},$4,$5,$6,$7,$8)`,
            [id(table,index),farm,id(equipment?'equipment':'workers',index),target.field_id,target.activity_id,target.starts_at,target.ends_at,target.status]);
          count[table]++;
        }
      }
      await db.query('INSERT INTO agripak.resource_demo_seeds(farm_id,record_counts) VALUES($1,$2::jsonb)',[farm,JSON.stringify(count)]);
    }
    const actual: Record<string,number> = {};
    for (const table of tables) {
      const [row] = await db.query(`SELECT count(*)::int AS count FROM agripak.${table} WHERE farm_id=$1 AND id=ANY($2::uuid[])`,
        [farm,Array.from({length:count[table]},(_,index)=>id(table,index))]);
      actual[table] = row.count;
    }
    results.push({farm:name,status:seeded?'verified existing':'inserted',...actual,
      workerCorrections:corrected.workers,serialCorrections:corrected.equipment});
  }
  return results;
}

async function auditResources(db: EntityManager, owner: string) {
  const farms: {farm_id:string;record_counts:Record<Table,number>}[] = await db.query(`SELECT s.farm_id,s.record_counts
    FROM agripak.resource_demo_seeds s JOIN agripak.farm_memberships m USING(farm_id)
    WHERE m.user_id=$1 AND m.role='owner'`,[owner]);
  const ids = (table:Table) => farms.flatMap(({farm_id,record_counts}) =>
    Array.from({length:record_counts[table]},(_,index)=>seedId(farm_id,table,index)));
  const [audit] = await db.query(`WITH w AS (
    SELECT lower(btrim(display_name)) AS name,worker_code,
      regexp_replace(details->>'cnic','[^0-9]','','g') AS cnic FROM agripak.workers WHERE id=ANY($1::uuid[])
  ), e AS (
    SELECT asset_code,lower(btrim(details->>'serial')) AS serial FROM agripak.equipment WHERE id=ANY($2::uuid[])
  ), bookings AS (
    SELECT farm_id,field_id,activity_id FROM agripak.equipment_allocations WHERE id=ANY($3::uuid[])
    UNION ALL SELECT farm_id,field_id,activity_id FROM agripak.worker_assignments WHERE id=ANY($4::uuid[])
  )
  SELECT (SELECT count(*)-count(DISTINCT name) FROM w)::int AS "duplicateNames",
    (SELECT count(*)-count(DISTINCT nullif(cnic,'')) FROM w)::int AS "duplicateOrMissingCnics",
    (SELECT count(*)-count(DISTINCT worker_code) FROM w)::int AS "duplicateWorkerCodes",
    (SELECT count(*)-count(DISTINCT asset_code) FROM e)::int AS "duplicateEquipmentCodes",
    (SELECT count(*)-count(DISTINCT nullif(serial,'')) FROM e)::int AS "duplicateOrMissingSerials",
    (SELECT count(*) FROM bookings b LEFT JOIN agripak.activities a ON (a.farm_id,a.id)=(b.farm_id,b.activity_id)
      LEFT JOIN agripak.fields f ON (f.farm_id,f.id)=(b.farm_id,coalesce(a.field_id,b.field_id))
      WHERE f.id IS NULL OR (b.activity_id IS NOT NULL AND
        (a.id IS NULL OR b.field_id IS DISTINCT FROM a.field_id)))::int AS "invalidBookingLinks"`,
  [ids('workers'),ids('equipment'),ids('equipment_allocations'),ids('worker_assignments')]);
  return audit;
}

async function main() {
  if (process.env.NODE_ENV !== 'development') throw new DatabaseConfigurationError('Set NODE_ENV=development to seed demonstration resources.');
  const owner = process.env.DEMO_OWNER_ID?.trim();
  if (!owner || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(owner)) throw new DatabaseConfigurationError('Set DEMO_OWNER_ID to the designated confirmed demo owner UUID.');
  const source = await createDataSource().initialize();
  try {
    const {results,audit} = await source.transaction(async db=>({
      results:await seedResources(db,owner),audit:await auditResources(db,owner),
    }));
    if (!results.length) throw new DatabaseConfigurationError('No farms are owned by the designated confirmed demo account.');
    console.table(results);
    console.log('Tracked demo identity and booking audit',audit);
  } finally { await source.destroy(); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) void main().catch(error => {
  console.error(safeDatabaseError(error));
  process.exitCode = 1;
});
