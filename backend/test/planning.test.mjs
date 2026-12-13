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

test('crop planning and scheduler persistence, dates and farm permissions', {timeout:60000}, async t => {
  const pg = await PGlite.create();
  let app;
  const originalFetch = globalThis.fetch;
  t.after(async () => { globalThis.fetch = originalFetch; await app?.close(); await pg.close(); });
  await pg.exec('CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY); CREATE SCHEMA agripak;');
  for (const file of ['0001-foundation.sql','0002-optional-field-boundary.sql','0003-field-soil.sql','0005-crop-scheduling.sql','0006-crop-codes.sql']) {
    await pg.exec(await readFile(new URL('../database/' + file, import.meta.url), 'utf8'));
  }
  class FixtureModule {}
  Module({ imports:[ConfigModule.forRoot({isGlobal:true,ignoreEnvFile:true}),FarmsModule] })(FixtureModule);
  app = await NestFactory.create(FixtureModule,{logger:false});
  const authOrigin = 'https://isolated-planning.invalid';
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
  const foreign = 'farms/' + other.id;
  const createField = (actor,root,name) => json(actor,root + '/fields','POST',{name,areaHa:2},201);
  const field = await createField(owner,path,'Canal field');
  const spare = await createField(owner,path,'North field');
  const foreignField = await createField(outsider,foreign,'Different farm');
  for (const [person, role] of [[manager,'manager'],[worker,'worker']]) {
    await pg.query('INSERT INTO agripak.user_profiles(id,display_name) VALUES ($1,$2)',[person.id,role]);
    await json(owner,path + '/members/' + person.id,'PUT',{role});
  }

  assert.equal((await request(null,path + '/crops')).status,401);
  assert.equal((await request(outsider,path + '/crops')).status,404);
  assert.equal((await request(worker,path + '/crop-types','POST',{name:'Wheat'})).status,403);
  const crop = await json(manager,path + '/crop-types','POST',{name:'Wheat'},201);
  assert.equal(crop.code,'A1-0100');
  const otherCrop = await json(outsider,foreign + '/crop-types','POST',{name:'Other farm wheat'},201);
  assert.equal(otherCrop.code,'A1-0101');
  assert.equal((await json(owner,path + '/crop-types/' + crop.id,'PUT',{name:'Durum wheat'})).code,crop.code);
  assert.equal((await request(owner,path + '/crop-types','POST',{name:'  DURUM WHEAT  '})).status,409);
  assert.equal((await request(owner,path + '/crop-types/' + crop.id,'PUT',{name:'Wheat',code:'fake'})).status,400);
  assert.equal((await request(owner,path + '/crop-types/' + otherCrop.id,'PUT',{name:'Forbidden'})).status,404);

  const seasonDraft = {name:'Fixture Rabi',kind:'rabi',startsOn:date(-30),endsOn:date(90)};
  const season = await json(owner,path + '/seasons','POST',seasonDraft,201);
  const cycleDraft = {fieldId:field.id,seasonId:season.id,cropTypeId:crop.id,startsOn:date(-10),endsOn:date(10),stage:'growing'};
  const cycle = await json(manager,path + '/crop-cycles','POST',cycleDraft,201);
  assert.equal((await request(owner,path + '/crop-cycles','POST',{...cycleDraft,startsOn:date(10),endsOn:date(20)})).status,409);
  assert.equal((await request(owner,path + '/crop-cycles','POST',{...cycleDraft,endsOn:date(-11)})).status,400);
  assert.equal((await request(owner,path + '/crop-cycles','POST',{...cycleDraft,fieldId:spare.id,startsOn:date(-45)})).status,400);
  assert.equal((await request(owner,path + '/crop-cycles','POST',{...cycleDraft,fieldId:foreignField.id})).status,404);
  assert.equal((await request(owner,path + '/crop-cycles','POST',{...cycleDraft,cropTypeId:otherCrop.id})).status,400);
  assert.equal((await request(owner,path + '/seasons/' + season.id,'PUT',{...seasonDraft,startsOn:date(-5)})).status,409);
  assert.equal((await request(owner,path + '/crop-types/' + crop.id,'DELETE')).status,409);
  const next = await json(owner,path + '/crop-cycles','POST',{...cycleDraft,startsOn:date(11),endsOn:date(30),stage:'planned'},201);
  await json(owner,path + '/crop-cycles/' + cycle.id,'PUT',{...cycleDraft,stage:'ready_to_harvest'});
  const records = await json(worker,path + '/crops');
  assert.equal(records.cycles.find(row=>row.id===cycle.id).stage,'ready_to_harvest');
  assert.ok(!records.cropTypes.some(item=>item.id===otherCrop.id));

  const activityDraft = {fieldId:field.id,cycleId:cycle.id,kind:'irrigation',startsAt:instant(24),endsAt:instant(25),
    status:'planned',quantity:2500,unit:'L',description:'Canal irrigation'};
  const task = await json(manager,path + '/activities','POST',activityDraft,201);
  const late = await json(owner,path + '/activities','POST',{
    ...activityDraft,kind:'fertilizer',quantity:10,unit:'kg',startsAt:instant(-48),endsAt:instant(-47),
  },201);
  assert.equal((await request(owner,path + '/activities','POST',{...activityDraft,fieldId:spare.id})).status,400);
  assert.equal((await request(owner,path + '/activities','POST',{...activityDraft,unit:'kg'})).status,400);
  assert.equal((await request(owner,path + '/activities','POST',{...activityDraft,endsAt:instant(23)})).status,400);
  assert.equal((await request(owner,path + '/activities/' + task.id,'PUT',{...activityDraft,status:'completed'})).status,400);
  assert.equal((await request(worker,path + '/activities/' + task.id,'DELETE')).status,403);
  assert.equal((await request(outsider,path + '/activities')).status,404);
  assert.deepEqual(await json(worker,path + '/activities'),[]);
  await pg.query(`INSERT INTO agripak.worker_assignments(farm_id,worker_id,activity_id,duty,starts_at,ends_at)
    SELECT $1,id,$2,'Check irrigation',now(),now()+interval '1 hour' FROM agripak.workers WHERE farm_id=$1 AND worker_code=$3`,
    [farm.id,task.id,'auth:'+worker.id]);
  assert.deepEqual((await json(worker,path + '/activities')).map(row=>row.id),[task.id]);
  const summary = await json(owner,path + '/operations-summary');
  assert.equal(summary.activeCrops[0].cropName,'Durum wheat');
  assert.deepEqual(summary.upcoming.map(row=>row.id),[task.id]);
  const saved = (await json(owner,path + '/activities')).find(row=>row.id===task.id);
  assert.equal(saved.quantity,2500);
  assert.equal(saved.cropName,'Durum wheat');

  if (process.env.AGRIPAK_PLANNING_BROWSER === '1') {
    const { verifyPlanning } = await import('./planning-browser-fixture.mjs');
    await verifyPlanning(base,authOrigin,owner.token,authentic.get(owner.token));
  }

  await json(owner,path + '/activities/' + late.id,'PUT',{...activityDraft,kind:'fertilizer',quantity:10,unit:'kg',
    startsAt:instant(-48),endsAt:instant(-47),status:'completed'});
  assert.ok((await json(owner,path + '/activities')).find(row=>row.id===late.id).completedAt);
  assert.equal((await request(owner,path + '/activities/' + late.id,'DELETE')).status,204);
  assert.equal((await request(owner,path + '/crop-cycles/' + cycle.id,'DELETE')).status,409);
  assert.equal((await request(owner,path + '/crop-cycles/' + next.id,'DELETE')).status,204);
});
