import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Module, ValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { PGlite } from '@electric-sql/pglite';
import { FarmsModule } from '../dist/farms/farms.module.js';
import { ApplicationDatabase } from '../dist/database/database.module.js';

const date = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0,10);
const instant = offset => new Date(Date.now() + offset * 3600000).toISOString();

test('Phase 7 resource allocation, stock ledger, permissions and persistence', {timeout:60000}, async t => {
  const pg = await PGlite.create();
  let app;
  const originalFetch = globalThis.fetch;
  t.after(async () => { globalThis.fetch = originalFetch; await app?.close(); await pg.close(); });
  await pg.exec('CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY); CREATE SCHEMA agripak;');
  for (const file of ['0001-foundation.sql','0002-optional-field-boundary.sql','0003-field-soil.sql','0005-crop-scheduling.sql','0006-crop-codes.sql','0007-farm-resources.sql','0008-resource-details.sql','0009-resource-identities.sql','0010-resource-requests.sql','0011-production-finance.sql']) {
    await pg.exec(await readFile(new URL('../database/' + file, import.meta.url), 'utf8'));
  }
  class FixtureModule {}
  Module({ imports:[ConfigModule.forRoot({isGlobal:true,ignoreEnvFile:true}),FarmsModule] })(FixtureModule);
  app = await NestFactory.create(FixtureModule,{logger:false});
  const authOrigin = 'https://isolated-resources.invalid';
  app.get(ConfigService).set('SUPABASE_URL', authOrigin);
  app.get(ConfigService).set('SUPABASE_PUBLISHABLE_KEY','fixture');
  app.get(ApplicationDatabase).run = operation => pg.transaction(tx => operation({query:async (sql,params)=>(await tx.query(sql,params)).rows}));
  app.useGlobalPipes(new ValidationPipe({ transform:true,whitelist:true,forbidNonWhitelisted:true }));
  app.setGlobalPrefix('api');
  app.enableCors({origin:/^http:\/\/127\.0\.0\.1:\d+$/});
  await app.listen(0,'127.0.0.1');
  const base = await app.getUrl();
  const authentic = new Map();
  globalThis.fetch = (url, options) => {
    assert.equal(url,authOrigin + '/auth/v1/user');
    const user = authentic.get(options.headers.Authorization.slice(7));
    return Promise.resolve(Response.json(user ?? {},{status:user ? 200 : 401}));
  };

  async function identity(name) {
    const id = randomUUID();
    await pg.query('INSERT INTO auth.users VALUES ($1)',[id]);
    const payload = {sub:id, role:'authenticated',aud:'authenticated', iss:authOrigin + '/auth/v1',exp:Math.floor(Date.now()/1000)+3600};
    const token = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url') + '.' +
      Buffer.from(JSON.stringify(payload)).toString('base64url') + '.' + randomUUID();
    authentic.set(token,{id,email:name+'@example.invalid',email_confirmed_at:'2025-01-01',user_metadata:{full_name:name}});
    return {id,token};
  }
  const [owner,manager,worker,outsider] = await Promise.all(['Owner','Manager','Worker','Other'].map(identity));
  function request(actor,path,method='GET',body) {
    return originalFetch(base + '/api/' + path, { method, headers:{'Content-Type':'application/json',
      ...(actor ? {Authorization:'Bearer ' + actor.token} : {})},body:body === undefined ? undefined : JSON.stringify(body)});
  }
  async function json(actor,path,method='GET',body,status=200) {
    const response = await request(actor,path,method,body);
    const result = await response.json();
    assert.equal(response.status,status, method + ' ' + path + ' ' + JSON.stringify(result));
    return result;
  }

  const createFarm = actor => json(actor,'farms','POST',{name:'Fixture farm',province:'Punjab',district:'Multan'},201);
  const farm = await createFarm(owner);


  const other = await createFarm(outsider);
  const path = 'farms/' + farm.id;
  const root = path + '/resources';
  const field = await json(owner,path + '/fields','POST',{name:'Canal field',areaHa:2},201);
  const foreignField = await json(outsider,'farms/' + other.id + '/fields','POST',{name:'Elsewhere',areaHa:1},201);
  for (const [person,role] of [[manager,'manager'],[worker,'worker']]) {
    await pg.query('INSERT INTO agripak.user_profiles(id,display_name) VALUES ($1,$2)',[person.id,role]);
    await json(owner,path + '/members/' + person.id,'PUT',{role});
  }
  const equipmentInput = {name:'Canal tractor',machineryType:'Tractor',condition:'good',maintenance:'clear',active:true};
  assert.equal((await request(null,root + '/equipment')).status,401);
  assert.equal((await request(worker,root + '/equipment')).status,403);
  assert.equal((await request(outsider,root + '/equipment')).status,404);
  const equipment = await json(manager,root + '/equipment','POST',equipmentInput,201);
  const workerRecord = await json(owner,root + '/workforce','POST',{name:'Field technician',phone:'555-0100',specialization:'Irrigation'},201);
  const seed = await json(owner,root + '/inventory','POST',{name:'Wheat seed',category:'seed',unit:'kg',minimumStock:2},201);
  assert.match(equipment.code,/^EQ-\d+$/);
  assert.match(workerRecord.code,/^WK-\d+$/);
  assert.match(seed.code,/^INV-\d+$/);
  assert.equal((await json(owner,root + '/equipment/' + equipment.id,'PUT',equipmentInput)).code,equipment.code);
  const activityInput = {fieldId:field.id,kind:'irrigation',startsAt:instant(-4),endsAt:instant(-3),status:'planned',description:'Fixture irrigation'};
  const activity = await json(owner,path + '/activities','POST',activityInput,201);
  const booking = {resourceId:equipment.id,fieldId:field.id,startsAt:instant(1),endsAt:instant(2),status:'planned'};
  const results = await Promise.all([request(owner,root + '/equipment/bookings','POST',booking),request(manager,root + '/equipment/bookings','POST',booking)]);
  assert.deepEqual(results.map(result=>result.status).sort(),[201,409]);
  const saved = await results.find(result=>result.ok).json();
  await json(owner,root + '/equipment/bookings/' + saved.id,'PUT',booking);
  await json(manager,root + '/equipment/bookings','POST',{...booking,fieldId:undefined,activityId:activity.id,startsAt:booking.endsAt,endsAt:instant(4)},201);
  assert.equal((await request(manager,root + '/equipment/bookings','POST',{...booking,fieldId:foreignField.id})).status,400);
  assert.equal((await request(worker,root + '/equipment/bookings/' + saved.id,'PUT',booking)).status,403);
  await json(owner,root + '/equipment/' + equipment.id,'PUT',{...equipmentInput,maintenance:'in_service'});
  assert.equal((await request(owner,root + '/equipment/bookings','POST',{...booking,startsAt:instant(6),endsAt:instant(7)})).status,409);
  await json(owner,root + '/equipment/' + equipment.id,'PUT',equipmentInput);
  const workerBooking = {...booking,fieldId:undefined,activityId:activity.id,resourceId:workerRecord.id,duty:'Monitor runoff'};
  await json(owner,root + '/workforce/bookings','POST',workerBooking,201);
  assert.equal((await request(owner,root + '/workforce/bookings','POST',workerBooking)).status,409);
  const workers = await json(manager,root + '/workforce');
  assert.ok(workers.records.some(item=>item.linked && item.code === null));
  assert.ok(workers.records.some(item=>item.id === workerRecord.id && !item.linked));
  assert.equal(workers.bookings[0].activityId,activity.id);

  const movement = {itemId:seed.id,requestId:randomUUID(),direction:'in',quantity:10,unitCost:12,occurredAt:instant(0)};
  const receipt = await json(manager,root + '/inventory/movements','POST',movement,201);
  assert.deepEqual(await json(manager,root + '/inventory/movements','POST',movement,201),receipt);
  assert.equal((await request(worker,root + '/inventory/movements','POST',movement)).status,403);
  const consumption = {...movement,requestId:randomUUID(),direction:'out',quantity:8,activityId:activity.id};
  assert.equal((await request(owner,root + '/inventory/movements','POST',consumption)).status,400);
  await json(owner,path + '/activities/' + activity.id,'PUT',{...activityInput,status:'completed'});
  await json(owner,root + '/inventory/movements','POST',consumption,201);
  assert.equal((await request(owner,root + '/inventory/movements','POST',{...consumption,requestId:randomUUID()})).status,409);
  const outs = await Promise.all(Array.from({length:2},()=>request(owner,root + '/inventory/movements','POST',
    {...movement,direction:'out',quantity:1.5,requestId:randomUUID()})));
  assert.deepEqual(outs.map(result=>result.status).sort(),[201,409]);
  const inventory = await json(owner,root + '/inventory');
  assert.equal(inventory.records[0].stock,0.5);
  assert.equal(inventory.movements.length,3);
  assert.equal(inventory.movements.find(item=>item.id===receipt.id).unitCost,12);
  assert.equal((await request(owner,root + '/inventory/' + seed.id,'DELETE')).status,409);
  assert.deepEqual(await json(worker,root + '/summary'),{equipment:1,workforce:2,inventory:1,lowStock:1});
  const people = {fatherName:'Test guardian',gender:'Other',birthDate:'1991-05-06',cnic:'00000-1234567-0',
    address:'Synthetic test address',city:'Multan',emergencyName:'Test contact',emergencyRelationship:'Sibling',
    emergencyPhone:'00000-1234567',joiningDate:'2025-05-06',designation:'Technician',employmentType:'Contract',
    experience:4,compensation:45000,frequency:'Monthly'};
  const profile = {name:'Field technician',phone:'00000-1234567',specialization:'Irrigation',details:people};
  await json(owner,root + '/workforce/' + workerRecord.id,'PUT',profile);
  assert.equal((await json(owner,root + '/workforce/' + workerRecord.id + '/private')).cnic,people.cnic);
  assert.equal((await request(manager,root + '/workforce/' + workerRecord.id + '/private')).status,403);
  assert.equal((await request(manager,root + '/workforce/' + workerRecord.id,'PUT',profile)).status,403);
  assert.equal((await request(owner,root + '/workforce/' + workerRecord.id,'PUT',{...profile,details:{...people,cnic:'invalid'}})).status,400);
  const publicWorkers = await json(manager,root + '/workforce');
  assert.equal(publicWorkers.records.find(item=>item.id===workerRecord.id).maskedCnic,'*****-*******-0');
  assert.equal(publicWorkers.payroll,undefined);
  assert.equal((await json(owner,root + '/workforce')).payroll[0].value,45000);
  assert.equal(inventory.records[0].valuation,6);
  await json(owner,root + '/inventory/movements','POST',{...movement,requestId:randomUUID(),quantity:1.5,unitCost:20},201);
  await json(owner,root + '/inventory/movements','POST',{...movement,requestId:randomUUID(),direction:'out',quantity:1},201);
  assert.equal((await json(owner,root + '/inventory')).records[0].valuation,18);
  assert.equal((await request(owner,root + '/workforce','POST',{...profile,name:'Another name',details:{...people,cnic:'0000012345670'}})).status,409);
  const machine = {...equipmentInput,details:{category:'Machinery',subcategory:'Heavy Machinery',ownership:'Owned',
    manufacturer:'Millat',model:'385',serial:'Test-385'}};
  await json(owner,root + '/equipment/' + equipment.id,'PUT',machine);
  assert.equal((await request(owner,root + '/equipment','POST',{...machine,details:{...machine.details,manufacturer:' MILLAT ',serial:' test-385 '}})).status,409);
  await json(owner,root + '/equipment','POST',{...machine,name:'Second tractor',details:{...machine.details,serial:'Test-386'}},201);
  const vehicle = await json(owner,root + '/equipment','POST',{...equipmentInput,name:'Farm trailer',machineryType:'Trailers',
    details:{category:'Transportation',subcategory:'Trailers',ownership:'Owned',manufacturingYear:2023,loadCapacity:1500,registrationNumber:'DEMO-42'}},201);
  assert.equal((await json(owner,root + '/equipment')).records.find(item=>item.id===vehicle.id).details.loadCapacity,1500);
  const requests = path + '/requests';
  const supply = {kind:'supplies',itemId:seed.id,name:'Wheat seed',category:'seed',quantity:1};
  const asset = {kind:'equipment',name:equipmentInput.name,category:'Machinery',quantity:1,unitEstimate:160,rentalDays:2};
  const draft = {title:'Canal resource plan',fieldId:field.id,requestedOn:new Date().toISOString().slice(0,10),
    startsAt:instant(24),endsAt:instant(72),priority:'high',description:'Fixture request',items:[asset,supply]};
  const requestRecord = await json(worker,requests,'POST',draft,201);
  assert.equal(requestRecord.code,'REQ-0100');
  await json(worker,requests + '/' + requestRecord.id,'PUT',{...draft,title:'Revised canal plan'});
  const requestPath = requests + '/' + requestRecord.id;
  const [pendingRequest] = await json(owner,requests);
  assert.equal(pendingRequest.title,'Revised canal plan');
  assert.equal(pendingRequest.estimate,338);
  assert.equal((await request(outsider,requests)).status,404);
  assert.equal((await request(worker,requestPath + '/actions','POST',{action:'approve'})).status,403);
  await json(worker,requestPath + '/actions','POST',{action:'submit'},201);
  assert.equal((await request(manager,requestPath + '/actions','POST',{action:'approve'})).status,403);
  await json(owner,requestPath + '/actions','POST',{action:'approve'},201);
  assert.equal((await json(owner,root + '/inventory')).records[0].stock,1);
  assert.equal((await json(owner,root + '/equipment')).bookings.length,2);
  const supplyLine = pendingRequest.items.find(item=>item.kind==='supplies');
  const equipmentLine = pendingRequest.items.find(item=>item.kind==='equipment');
  const issue = {operationId:randomUUID(),lineId:supplyLine.id,quantity:0.5};
  assert.equal((await json(manager,requestPath + '/fulfill','POST',issue,201)).status,'partial');
  assert.equal((await request(manager,requestPath + '/fulfill','POST',issue)).status,409);
  assert.equal((await request(manager,requestPath + '/fulfill','POST',{...issue,operationId:randomUUID(),quantity:1})).status,400);
  const occupiedAsset = await json(manager,root + '/equipment/bookings','POST',{resourceId:equipment.id,fieldId:field.id,
    startsAt:draft.startsAt,endsAt:draft.endsAt,status:'planned'},201);
  assert.equal((await request(manager,requestPath + '/fulfill','POST',{operationId:randomUUID(),lineId:equipmentLine.id,assets:[equipment.id],actualUnitCost:270})).status,409);
  assert.equal((await request(manager,root + '/equipment/bookings/' + occupiedAsset.id,'DELETE')).status,204);
  assert.equal((await json(manager,requestPath + '/assets/' + equipmentLine.id))[0].id,equipment.id);
  assert.equal((await json(manager,requestPath + '/fulfill','POST',{operationId:randomUUID(),lineId:equipmentLine.id,assets:[equipment.id],actualUnitCost:270},201)).status,'partial');
  const finalIssue = await json(manager,requestPath + '/fulfill','POST',{...issue,operationId:randomUUID()},201);
  assert.equal(finalIssue.status,'fulfilled');
  const [fulfilled] = await json(owner,requests);
  assert.equal(fulfilled.actual,288);
  assert.equal(fulfilled.history.length,5);
  const shortage = await json(owner,requests,'POST',{...draft,title:'Additional seed request',items:[{...supply,unitEstimate:18}]},201);
  const shortagePath = requests + '/' + shortage.id;
  await json(owner,shortagePath + '/actions','POST',{action:'submit'},201);
  await json(owner,shortagePath + '/actions','POST',{action:'approve'},201);
  const [shortageLine] = (await json(owner,requests)).find(item=>item.id===shortage.id).items;
  assert.equal((await request(manager,shortagePath + '/fulfill','POST',{operationId:randomUUID(),lineId:shortageLine.id,quantity:1})).status,409);
  const past = instant(-48).slice(0,10);
  const crop = await json(owner,path+'/crop-types','POST',{name:'Fixture wheat'},201);
  const season = await json(owner,path+'/seasons','POST',{name:'Finance fixture',kind:'rabi',startsOn:instant(-2400).slice(0,10),endsOn:instant(240).slice(0,10)},201);
  const cycle = await json(owner,path+'/crop-cycles','POST',{fieldId:field.id,seasonId:season.id,cropTypeId:crop.id,
    startsOn:instant(-480).slice(0,10),endsOn:instant(48).slice(0,10),stage:'growing'},201);
  const harvest = await json(manager,path+'/harvests','POST',{cycleId:cycle.id,date:past,quantity:3,loss:.5,unit:'maund'},201);
  const [harvested] = await json(owner,path+'/harvests');
  assert.equal(harvested.kg,120);
  assert.equal(harvested.lossKg,20);
  assert.ok(Math.abs(harvested.yield-20.23428)<.01);
  const salePath = path+'/harvests/'+harvest.id+'/sales';
  const sale = {operationId:randomUUID(),buyer:'Fixture mill',date:past,quantity:1,unit:'maund',price:3000,payment:'unpaid'};
  assert.equal((await request(manager,salePath,'POST',sale)).status,403);
  const receiptSale = await json(owner,salePath,'POST',sale,201);
  assert.deepEqual(await json(owner,salePath,'POST',sale,201),receiptSale);
  const saleRace = await Promise.all(Array.from({length:2},()=>request(owner,salePath,'POST',{...sale,operationId:randomUUID()})));
  assert.deepEqual(saleRace.map(result=>result.status).sort(),[201,409]);
  const finances = path+'/finances';
  assert.equal((await request(manager,finances)).status,403);
  assert.equal((await request(outsider,finances)).status,404);
  const budget = await json(manager,finances+'/budgets','POST',{purpose:'Fixture handling',amount:500,fieldId:field.id},201);
  const decision = finances+'/budgets/'+budget.id+'/actions';
  assert.equal((await request(manager,decision,'POST',{action:'approve'})).status,403);
  await json(owner,decision,'POST',{action:'approve',amount:450},201);
  const funding = {operationId:randomUUID(),action:'disburse',amount:400};
  await json(owner,decision,'POST',funding,201);
  await json(owner,decision,'POST',funding,201);
  assert.equal((await request(owner,decision,'POST',{action:'disburse',amount:70})).status,409);
  await json(owner,finances+'/transactions','POST',{direction:'expense',payment:'paid',amount:220,date:past,category:'Handling',
    description:'Fixture costs',cycleId:cycle.id,budgetId:budget.id},201);
  const loan = await json(owner,finances+'/loans','POST',{lender:'Fixture lender',purpose:'Seasonal capital',
    date:instant(-1000).slice(0,10),principal:1200,rate:12,months:3},201);
  const beforePayment = await json(owner,finances);
  const paymentPath = finances+'/installments/'+beforePayment.loans.find(item=>item.id===loan.id).installments[0].id+'/payments';
  const repay = {operationId:randomUUID(),principal:400,interest:12,date:past};
  await json(owner,paymentPath,'POST',repay,201);
  await json(owner,paymentPath,'POST',repay,201);
  assert.equal((await request(owner,paymentPath,'POST',{...repay,operationId:randomUUID()})).status,409);
  const report = await json(owner,finances);
  assert.equal(report.rows.filter(row=>row.category==='Produce sales').length,2);
  assert.equal(report.budgets[0].remaining,180);
  assert.equal(report.loans[0].outstanding,800);
  assert.equal(report.rows.find(row=>row.category==='Loan proceeds').bucket,'financing');
  assert.equal((await json(owner,finances+'/fields/'+field.id)).crops[0],'Fixture wheat');
  assert.equal((await json(outsider,'finances')).rows.length,0);
  if (process.env.AGRIPAK_RESOURCE_BROWSER === '1') {
    const second = await json(owner,'farms','POST',{name:'Separate farm',province:'Punjab',district:'Multan'},201);
    const secondRoot = 'farms/' + second.id + '/resources/';
    await json(owner,secondRoot + 'equipment','POST',{...equipmentInput,name:'Separate tractor'},201);
    await json(owner,secondRoot + 'workforce','POST',{name:'Separate worker'},201);
    await json(owner,secondRoot + 'inventory','POST',{name:'Separate stock',unit:'kg',category:'seed'},201);
    const { verifyResources } = await import('./resources-browser-fixture.mjs');
    await verifyResources(base,authOrigin,owner.token,authentic.get(owner.token),farm.id,second.id);
  }
});
