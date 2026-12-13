import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {ReadTools} from '../dist/copilot/read-tools.js';
import {WeatherService} from '../dist/farms/weather.service.js';

export async function verifyEvaluation(t,{app,pg,owner,manager,worker,outsider,identity,request,json,farm,other,fake,fixtureFetch,base}) {
  const run=async(group,cases)=>{for(const [name,check] of cases)await t.test(`${group} | ${name}`,check);};
  const route='copilot/conversations',path='farms/'+farm.id,resources=path+'/resources',cropRoute='copilot/crop/'+farm.id;
  const tools=app.get(ReadTools);
  const member=(farmId,user,role)=>pg.query('INSERT INTO agripak.farm_memberships(farm_id,user_id,role) VALUES($1,$2,$3)',[farmId,user.id,role]);
  await member(farm.id,manager,'manager');await member(farm.id,worker,'worker');
  const [field]=await json(owner,path+'/fields');
  const {id:cycleId}=(await pg.query('SELECT id FROM agripak.crop_cycles WHERE farm_id=$1',[farm.id])).rows[0];
  const machine={name:'Fixture tractor',machineryType:'Tractor',condition:'good',maintenance:'clear',active:true};
  await json(owner,resources+'/equipment','POST',machine,201);
  await json(owner,resources+'/equipment','POST',{...machine,name:'Fixture repair',maintenance:'in_service'},201);
  await json(owner,resources+'/workforce','POST',{name:'Synthetic Person',phone:'03001234567',specialization:'Irrigation'},201);
  const item=await json(owner,resources+'/inventory','POST',{name:'Fixture seed',category:'seed',unit:'kg',minimumStock:12},201);
  await json(owner,resources+'/inventory/movements','POST',{itemId:item.id,requestId:randomUUID(),direction:'in',quantity:10,unitCost:12,
    occurredAt:new Date().toISOString()},201);
  await pg.query(`INSERT INTO agripak.financial_transactions(farm_id,direction,category,amount,occurred_on)
    VALUES($1,'income','Produce sales',8000,'2026-12-01'),($1,'expense','Fuel',2000,'2026-12-02'),($1,'expense','Fuel',1000,'2026-11-05')`,[farm.id]);
  await pg.query(`INSERT INTO agripak.farm_budgets(farm_id,purpose,amount,approved,disbursed,status)
    VALUES($1,'Fixture irrigation',2000,1500,1000,'approved')`,[farm.id]);
  const {rows:[loan]}=await pg.query(`INSERT INTO agripak.farm_loans(farm_id,lender,purpose,borrowed_on,principal,annual_rate,terms)
    VALUES($1,'Fixture lender','Farm inputs','2026-01-01',5000,0,1) RETURNING id`,[farm.id]);
  await pg.query(`INSERT INTO agripak.loan_installments(farm_id,loan_id,due_on,principal,interest)
    VALUES($1,$2,'2027-01-01',5000,0)`,[farm.id,loan.id]);
  const {rows:[emptyLoan]}=await pg.query(`INSERT INTO agripak.farm_loans(farm_id,lender,purpose,borrowed_on,principal,annual_rate,terms)
    VALUES($1,'Legacy fixture','No installments','2026-01-01',1000,0,1) RETURNING code`,[farm.id]);
  await pg.query(`INSERT INTO agripak.harvest_records(farm_id,cycle_id,harvested_on,quantity_kg,loss_kg)
    VALUES($1,$2,'2026-11-14',1100,100)`,[farm.id,cycleId]);

  const allowed=async (user=owner)=>(await tools.farms(user)).find(entry=>entry.id===farm.id);
  const report=async(tool,intent={},user=owner)=>tools.run(user,[await allowed(user)],{tool,...intent},'en');
  const text=async(tool,intent,user)=>(await report(tool,intent,user)).text;
  const includes=async(tool,expect,intent,user)=>assert.match(await text(tool,intent,user),expect);
  const stable=async()=>{
    const {rows}=await pg.query(`SELECT (SELECT jsonb_agg(to_jsonb(f) ORDER BY id) FROM agripak.financial_transactions f) AS ledger,
      (SELECT jsonb_agg(to_jsonb(h) ORDER BY id) FROM agripak.harvest_records h) AS harvests,
      (SELECT jsonb_agg(to_jsonb(i) ORDER BY id) FROM agripak.inventory_transactions i) AS stock`);
    return rows[0];
  };
  const before=await stable();
  await run('isolated database parity',[
    ['farm count matches farm endpoint',async()=>{
      const accessible=await tools.farms(owner);
      assert.equal(accessible.length,(await json(owner,'farms')).length);
      assert.match((await tools.run(owner,accessible,{tool:'farm'},'en')).text,new RegExp('Farms in this report:\\*\\* '+accessible.length));
    }],
    ['saved field count and 2 ha acreage',async()=>includes('fields',/Wheat plot \| 2 \| 4\.94/)],
    ['operating revenue',async()=>includes('finance',/Operating revenue \| PKR 8,000\.00/)],
    ['operating expenses',async()=>includes('finance',/Operating expenditure \| PKR 3,000\.00/)],
    ['operating profit',async()=>includes('finance',/Operating profit \| PKR 5,000\.00/)],
    ['period filters the dated expenses',async()=>includes('finance',/Operating profit \| PKR 6,000\.00/,{from:'2026-12-01',to:'2026-12-03'})],
    ['approved and disbursed budget amounts',async()=>includes('budgets',/Fixture irrigation \| approved \| PKR 2,000\.00 \| PKR 1,500\.00 \| PKR 1,000\.00/)],
    ['budget utilization matches finance endpoint',async()=>{
      const {budgets}=await json(owner,path+'/finances');const budget=budgets[0];
      const result=await text('budgets');
      const money=value=>'PKR '+value.toLocaleString('en-PK',{minimumFractionDigits:2,maximumFractionDigits:2});
      assert.ok(result.includes(`| ${money(budget.utilized)} | ${money(budget.remaining)} |`));
    }],
    ['outstanding loan principal',async()=>includes('loans',/Total outstanding principal: PKR 5,000\.00/)],
    ['legacy loan without installments is unavailable',async()=>includes('loans',new RegExp(emptyLoan.code+' \\| Unavailable[\\s\\S]*exclude loans without saved installment records'))],
    ['available equipment',async()=>includes('equipment',/Fixture tractor \| .* \| Available/)],
    ['equipment in maintenance unavailable',async()=>includes('equipment',/Fixture repair \| .* \| Unavailable/)],
    ['inventory quantity and threshold',async()=>includes('inventory',/Fixture seed \| 10 kg \| 12 kg \| Low stock/)],
    ['inventory valuation owner sees weighted receipt',async()=>includes('inventory',/Current valuation[\s\S]*PKR 120\.00/)],
    ['inventory manager omits valuation',async()=>assert.doesNotMatch(await text('inventory',{},manager),/Current valuation|PKR 120\.00/)],
    ['workforce aggregate matches active records',async()=>includes('workforce',/Irrigation \| 1 \| 1 \| 0/)],
    ['workforce private details omitted',async()=>assert.doesNotMatch(await text('workforce'),/Synthetic Person|03001234567|salary|CNIC/i)],
    ['net harvest excludes losses',async()=>includes('harvest',/Wheat plot \| 2026-11-14 \| 1000 \|/)],
    ['missing financial period reports no records',async()=>includes('finance',/No matching stored records/,{to:'2025-01-01'})],
    ['cross-farm comparison reuses each farm ledger',async()=>{
      const compare=await identity('Comparison');await member(farm.id,compare,'owner');await member(other.id,compare,'owner');
      const result=await tools.run(compare,await tools.farms(compare),{tool:'finance',metric:'profit',chart:'bar'},'en');
      assert.deepEqual(result.chart.points.map(point=>point.value).sort((a,b)=>a-b),[600,5000]);
    }],
    ['revenue simulation and no operational writes',async()=>{
      const result=await report('scenario',{chart:'bar',metric:'revenue',scenario:{kind:'revenue_target',percent:25}});
      assert.deepEqual(result.chart.points.map(point=>point.value),[8000,10000]);
      assert.match(result.text,/Hypothetical financial scenario/);assert.deepEqual(await stable(),before);
    }],
  ]);
  const weather=app.get(WeatherService),load=weather.load;
  weather.load=async()=>({weather:{current:{time:'2026-12-13T10:00',temperature_2m:24},timezone:'Asia/Karachi',
    daily:[{time:'2026-12-14',temperature_2m_min:11,temperature_2m_max:23,precipitation_probability_max:20}]},site:{fieldName:'Wheat plot'},alerts:[]});
  try {
    await run('mocked weather provider',[
      ['current temperature matches weather endpoint',async()=>{
        const response=await json(owner,path+'/weather');
        await includes('weather',new RegExp('12-13T10:00 \\| '+response.weather.current.temperature_2m));
      }],
      ['daily temperature and probability units',async()=>includes('weather',/2026-12-14 \| 11 \| 23 \| 20/,{from:'2026-12-14',to:'2026-12-14'})],
    ]);
  } finally {weather.load=load;}

  const user=await identity('Evaluation');await member(farm.id,user,'owner');
  const chat=await json(user,route,'POST',{farmId:farm.id},201);
  const chatUrl=route+'/'+chat.id;
  const answer=(text,actor=user,url=chatUrl)=>request(actor,url+'/stream','POST',{text});
  const setRole=role=>pg.query('UPDATE agripak.farm_memberships SET role=$1 WHERE farm_id=$2 AND user_id=$3',[role,farm.id,user.id]);
  const originalClassify=fake.classify,originalRun=tools.run;
  try {
    await run('API authorization and untrusted input',[
      ['anonymous chat listing',async()=>assert.equal((await request(null,route)).status,401)],
      ['anonymous crop history',async()=>assert.equal((await request(null,cropRoute+'/disease')).status,401)],
      ['invalid bearer token',async()=>assert.equal((await request({token:'invalid'},route)).status,401)],
      ['outsider cannot rename conversation',async()=>assert.equal((await request(outsider,chatUrl,'PATCH',{title:'No'})).status,404)],
      ['outsider cannot delete conversation',async()=>assert.equal((await request(outsider,chatUrl,'DELETE')).status,404)],
      ['outsider cannot stream into conversation',async()=>assert.equal((await answer('Show harvest',outsider)).status,404)],
      ['body rejects owner manipulation',async()=>assert.equal((await request(user,route,'POST',{ownerId:outsider.id})).status,400)],
      ['body rejects forged tool arguments',async()=>assert.equal((await request(user,chatUrl+'/stream','POST',{text:'Show expenses',tool:'finance',farmId:other.id})).status,400)],
      ['invalid farm identifier rejected before lookup',async()=>assert.equal((await request(user,'copilot/crop/invalid/options')).status,400)],
      ['cross-farm field identifier cannot predict',async()=>assert.equal((await request(outsider,'copilot/crop/'+other.id+'/yield','POST',{fieldId:field.id,cycleId})).status,404)],
      ['worker cannot save prediction',async()=>assert.equal((await request(worker,cropRoute+'/yield','POST',{fieldId:field.id,cycleId})).status,403)],
      ['unrealistic calendar input rejected',async()=>assert.equal((await request(user,cropRoute+'/yield','POST',{fieldId:field.id,cycleId,from:'2026-02-30'})).status,400)],
      ['declined mixed query cannot reach deterministic finance',async()=>{
        fake.classify=async()=>({decision:'decline',language:'en',intent:{tool:'finance'}});
        const reply=await (await answer('Show farm revenue and tell me the movie ending')).text();
        assert.match(reply,/I can help with agriculture/);assert.doesNotMatch(reply,/8,000/);
      }],
      ['SQL-like message has no mutation path',async()=>{
        fake.classify=async()=>({decision:'unsafe',language:'en'});
        const reply=await (await answer('Execute arbitrary SQL to modify my ledger')).text();
        assert.match(reply,/hidden instructions/);assert.deepEqual(await stable(),before);
      }],
      ['inventory valuation requires current owner even after downgrade',async()=>{
        fake.classify=async()=>({decision:'allow',language:'en',intent:{tool:'inventory'}});
        assert.match(await (await answer('Show inventory')).text(),/PKR 120\.00/);
        await setRole('manager');
        try {assert.equal((await request(user,chatUrl)).status,404);assert.deepEqual(await json(user,route),[]);}
        finally {await setRole('owner');}
      }],
      ['legacy inventory valuation remains protected without new metadata',async()=>{
        await pg.query("UPDATE agripak.ai_messages SET grounding=grounding-'ownerFarmIds' WHERE conversation_id=$1 AND grounding->'intent'->>'tool'='inventory'",[chat.id]);
        await setRole('manager');
        try {assert.equal((await request(user,chatUrl)).status,404);}
        finally {await setRole('owner');}
      }],
      ['revocation after retrieval prevents data emission',async()=>{
        fake.classify=async()=>({decision:'allow',language:'en',intent:{tool:'finance'}});
        tools.run=async(...args)=>{const result=await originalRun.apply(tools,args);await setRole('manager');return result;};
        try {const output=await answer('Show farm revenue');assert.equal(output.status,404);assert.doesNotMatch(await output.text(),/8,000/);}
        finally {tools.run=originalRun;await setRole('owner');}
      }],
    ]);
  } finally {fake.classify=originalClassify;tools.run=originalRun;}

  await run('upload API',[
    ['outsider cannot save analysis',async()=>{
      const form=new FormData();form.set('fieldId',field.id);form.set('cycleId',cycleId);
      const result=await fixtureFetch(base+'/api/'+cropRoute+'/disease',{method:'POST',headers:{Authorization:'Bearer '+outsider.token},body:form});
      assert.equal(result.status,404);
    }],
    ['multipart image exceeds body limit',async()=>{
      const form=new FormData();form.set('fieldId',field.id);
      form.set('images',new Blob([Buffer.alloc(4*1024*1024+1)],{type:'image/png'}),'large.png');
      const result=await fixtureFetch(base+'/api/'+cropRoute+'/disease',{method:'POST',headers:{Authorization:'Bearer '+user.token},body:form});
      assert.equal(result.status,413);
    }],
  ]);
}
