import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { NestFactory } from '@nestjs/core';
import { Module, ValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { PGlite } from '@electric-sql/pglite';
import { AuthModule } from '../dist/auth/auth.module.js';
import { FarmsModule } from '../dist/farms/farms.module.js';
import { ApplicationDatabase } from '../dist/database/database.module.js';

// Exercise real Nest routes and SQL against an in-memory PostgreSQL fixture.
test('profile provisioning and farm authorization', async t => {
  const pg = await PGlite.create();
  t.after(() => pg.close());
  await pg.exec("CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,created_at timestamptz DEFAULT now(),is_anonymous boolean DEFAULT false,raw_user_meta_data jsonb); CREATE SCHEMA agripak;");
  for (const file of ['0001-foundation.sql','0002-optional-field-boundary.sql','0003-field-soil.sql','0005-crop-scheduling.sql',
    '0006-crop-codes.sql','0007-farm-resources.sql','0008-resource-details.sql','0009-resource-identities.sql',
    '0010-resource-requests.sql','0011-production-finance.sql','0012-weather.sql']) {
    await pg.exec(await readFile(new URL('../database/' + file, import.meta.url), 'utf8'));
  }
  class FixtureModule {}
  Module({ imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), AuthModule, FarmsModule] })(FixtureModule);
  const app = await NestFactory.create(FixtureModule, { logger: false });
  t.after(() => app.close());
  const project = 'https://isolated-auth.invalid';
  const config = app.get(ConfigService);
  config.set('SUPABASE_URL', project);
  config.set('SUPABASE_PUBLISHABLE_KEY', 'test-only');
  app.get(ApplicationDatabase).run = callback => pg.transaction(tx =>
    callback({ query: async (sql, args) => (await tx.query(sql, args)).rows }));
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
  app.setGlobalPrefix('api');
  app.enableCors({ origin: /^http:\/\/127\.0\.0\.1:\d+$/ });
  await app.listen(0, '127.0.0.1');
  const address = await app.getUrl();
  const accepted = new Map();
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = (url, options) => {
    assert.equal(url, project + '/auth/v1/user');
    const user = accepted.get(options.headers.Authorization.slice(7));
    return Promise.resolve(Response.json(user ?? {}, { status: user ? 200 : 401 }));
  };
  async function fixture(name, confirmed = true, overrides = {}) {
    const id = randomUUID();
    const claims = { sub: id, aud: 'authenticated', role: 'authenticated', iss: project + '/auth/v1',
      exp: Math.floor(Date.now() / 1000) + 3600, ...overrides };
    const token = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url') + '.' +
      Buffer.from(JSON.stringify(claims)).toString('base64url') + '.' + randomUUID();
    accepted.set(token, { id, email: name + '@example.invalid', email_confirmed_at: confirmed ? new Date().toISOString() : null,
      user_metadata: { full_name: name } });
    await pg.query('INSERT INTO auth.users(id,email,email_confirmed_at,raw_user_meta_data) VALUES ($1,$2,$3,$4)', [id,name+'@example.invalid',confirmed?new Date():null,JSON.stringify({full_name:name})]);
    return { id, token };
  }
  async function request(actor, path, method = 'GET', body) {
    return originalFetch(address + '/api/' + path, { method, headers: {
      'Content-Type': 'application/json', ...(actor ? { Authorization: 'Bearer ' + actor.token } : {}),
    }, body: body === undefined ? undefined : JSON.stringify(body) });
  }
  const owner = await fixture('Owner'), manager = await fixture('Manager'), worker = await fixture('Worker'), outsider = await fixture('Other');
  assert.equal((await request(null, 'auth/me')).status, 401);
  assert.equal((await request({ token: 'invalid' }, 'auth/me')).status, 401);
  for (const claim of [{ exp: 1 }, { iss: 'https://unrelated.invalid' }, { aud: 'other' }]) {
    assert.equal((await request(await fixture('Rejected', true, claim), 'auth/me')).status, 401);
  }
  const revoked = await fixture('Revoked');
  accepted.delete(revoked.token);
  assert.equal((await request(revoked, 'auth/me')).status, 401);
  assert.equal((await request(await fixture('Pending', false), 'auth/me')).status, 403);
  for (const actor of [owner, manager, worker, outsider, owner]) assert.equal((await request(actor, 'auth/me')).status, 200);
  assert.equal((await pg.query('SELECT count(*)::int AS n FROM agripak.user_profiles')).rows[0].n, 4);
  assert.equal((await request(owner, 'auth/profile', 'PATCH', { displayName: '  Farm owner  ' })).status, 200);
  assert.equal((await (await request(owner, 'auth/me')).json()).displayName, 'Farm owner');
  assert.equal((await request(owner, 'auth/profile', 'PATCH', { displayName: 'x', role: 'owner' })).status, 400);
  const created = await request(owner, 'farms', 'POST', { name: 'Test farm', district: 'Multan', province: 'Punjab' });
  assert.equal(created.status, 201);
  const farm = await created.json();
  assert.equal(farm.role, 'owner');
  const path = 'farms/' + farm.id;
  for (const [actor, role] of [[manager,'manager'],[worker,'worker']]) {
    assert.equal((await request(owner, path + '/members/' + actor.id, 'PUT', { role })).status, 200);
  }
  const fieldsPath = path + '/fields';
  const outline = { type: 'Polygon', coordinates: [[[71,30],[71.002,30],[71.002,30.002],[71,30.002],[71,30]]] };
  const payload = { name: 'Mapped field', boundary: outline, soilNotes: 'Sandy loam', areaHa: 99 };
  assert.equal((await request(worker, fieldsPath, 'POST', payload)).status, 403);
  assert.equal((await request(outsider, fieldsPath)).status, 404);
  assert.equal((await request(owner, fieldsPath, 'POST', { ...payload, farmId: randomUUID() })).status, 400);
  const added = await request(manager, fieldsPath, 'POST', payload);
  assert.equal(added.status, 201);
  const mapped = await added.json();
  assert.ok(mapped.areaHa > 4 && mapped.areaHa < 5);
  assert.equal(mapped.soilNotes, 'Sandy loam');
  assert.equal((await request(owner, fieldsPath, 'POST', payload)).status, 409);
  assert.equal((await request(owner, fieldsPath, 'POST', { ...payload,
    boundary: { type: 'Polygon', coordinates: [[[71,30],[71.002,30.002],[71.002,30],[71,30.002],[71,30]]] },
  })).status, 400);
  const mappedPath = fieldsPath + '/' + mapped.id;
  assert.deepEqual((await (await request(worker, mappedPath)).json()).boundary, outline);
  assert.equal((await request(worker, mappedPath, 'PATCH', { soilNotes: 'Unauthorized' })).status, 403);
  const patched = await request(manager, mappedPath, 'PATCH', { soilNotes: 'Clay loam' });
  assert.equal(patched.status, 200);
  assert.deepEqual((await patched.json()).boundary, outline);
  const otherFarm = await (await request(owner, 'farms', 'POST', { name: 'Disposable farm', district: 'Multan', province: 'Punjab' })).json();
  assert.equal((await request(owner, 'farms/' + otherFarm.id + '/fields/' + mapped.id)).status, 404);
  assert.equal((await request(owner, 'farms/' + otherFarm.id + '/fields/' + mapped.id, 'DELETE')).status, 404);
  assert.equal((await request(manager, path, 'DELETE')).status, 403);
  assert.equal((await request(owner, path, 'DELETE')).status, 409);
  const memberships = await (await request(owner, 'farms')).json();
  assert.equal(memberships.find(item => item.id === farm.id).fieldCount, 1);
  assert.equal((await request(manager, mappedPath, 'DELETE')).status, 204);
  assert.deepEqual(await (await request(worker, fieldsPath)).json(), []);
  assert.equal((await request(owner, 'farms/' + otherFarm.id, 'DELETE')).status, 204);
  assert.equal((await request(owner, 'farms/' + otherFarm.id)).status, 404);
  assert.equal((await request(manager, path, 'PATCH', { name: 'New name' })).status, 200);
  assert.equal((await request(worker, path)).status, 200);
  const field = (await pg.query("INSERT INTO agripak.fields(farm_id,name,area_ha) VALUES ($1,'Fixture field',2) RETURNING id", [farm.id])).rows[0];
  const activity = (await pg.query(`INSERT INTO agripak.activities(farm_id,field_id,kind,starts_at,ends_at)
    VALUES ($1,$2,'irrigation',now(),now()+interval '1 hour') RETURNING id`, [farm.id, field.id])).rows[0];
  const assignment = (await pg.query(`INSERT INTO agripak.worker_assignments(farm_id,worker_id,activity_id,duty,starts_at,ends_at)
    SELECT $1,id,$2,'Inspect irrigation',now(),now()+interval '1 hour' FROM agripak.workers WHERE farm_id=$1 AND worker_code=$3 RETURNING id`,
    [farm.id, activity.id, 'auth:' + worker.id])).rows[0];
  const assignments = path + '/my-assignments';
  const statusPath = assignments + '/' + assignment.id + '/status';
  assert.equal((await (await request(worker, assignments)).json())[0].id, assignment.id);
  assert.equal((await request(manager, statusPath, 'PATCH', { status: 'in_progress' })).status, 404);
  assert.equal((await request(worker, statusPath, 'PATCH', { status: 'completed' })).status, 409);
  for (const status of ['in_progress','completed']) assert.equal((await request(worker, statusPath, 'PATCH', { status })).status, 200);
  assert.equal((await request(worker, path, 'PATCH', { name: 'Denied' })).status, 403);
  assert.equal((await request(manager, path + '/members/' + manager.id, 'PUT', { role: 'owner' })).status, 403);
  assert.equal((await request(worker, path + '/members')).status, 403);
  assert.equal((await request(outsider, path)).status, 404);
  assert.equal((await request(outsider, path + '/members/' + outsider.id, 'PUT', { role: 'manager' })).status, 404);
  assert.deepEqual(await (await request(outsider, 'farms')).json(), []);
  assert.equal((await request(owner, path + '/members/' + worker.id, 'PUT', { role: 'owner' })).status, 400);
  assert.equal((await request(owner, path + '/members/' + owner.id, 'DELETE')).status, 409);
  assert.equal((await request(owner, path + '/members/' + worker.id, 'DELETE')).status, 204);
  assert.equal((await request(worker, path)).status, 404);
  if (process.env.AGRIPAK_MAP_BROWSER === '1') {
    const { verifyMap } = await import('./map-browser-fixture.mjs');
    await t.test('Farm Vision in desktop and mobile Edge', async sub => {
      await verifyMap(sub, { apiUrl: address, authOrigin: project, token: owner.token, user: accepted.get(owner.token),
        list: async name => {
          const farms = await (await request(owner, 'farms')).json();
          return (await request(owner, 'farms/' + farms.find(farm => farm.name === name).id + '/fields')).json();
        },
      });
    });
  }
  await t.test('Phase 11 registration, approval, suspension and field isolation', async()=>{
    await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE authenticator;');
    await pg.exec(await readFile(new URL('../database/0016-team-access.sql',import.meta.url),'utf8'));
    await pg.query('INSERT INTO agripak.team_config(owner_id) VALUES($1)',[owner.id]);
    config.set('AGRIPAK_OWNER_ID',owner.id);
    const applicant=await fixture('Applicant',false);
    assert.equal((await request(applicant,'auth/me')).status,403);
    await pg.query('UPDATE auth.users SET email_confirmed_at=now() WHERE id=$1',[applicant.id]);
    accepted.get(applicant.token).email_confirmed_at=new Date().toISOString();
    assert.equal((await (await request(applicant,'auth/me')).json()).status,'pending');
    assert.equal((await request(applicant,'farms')).status,403);
    assert.equal((await request(applicant,'team')).status,403);
    const team=await (await request(owner,'team')).json();
    assert.equal(team.accounts[0].id,applicant.id);
    assert.equal(team.accounts[0].emails[0].status,'queued');
    const decision=(data,target=applicant)=>request(owner,'team/'+target.id+'/decision','POST',data);
    assert.equal((await decision({action:'suspend'},owner)).status,409);
    assert.equal((await decision({action:'approve',role:'owner',farmIds:[farm.id]})).status,400);
    assert.equal((await decision({action:'approve',role:'supervisor',farmIds:[farm.id]})).status,400);
    const input={action:'approve',role:'supervisor',farmIds:[farm.id],fieldIds:[field.id]};
    const approvals=await Promise.all([decision(input),decision(input)]);
    assert.deepEqual(approvals.map(result=>result.status).sort(),[201,409]);
    assert.equal((await (await request(applicant,'auth/me')).json()).status,'approved');
    assert.equal((await request(applicant,'farms')).status,403);
    const parts=applicant.token.split('.');
    const claims=JSON.parse(Buffer.from(parts[1],'base64url').toString());
    claims.amr=[{method:'password',timestamp:Math.ceil(Date.now()/1000)+1}];
    const current=parts[0]+'.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.'+randomUUID();
    accepted.set(current,accepted.get(applicant.token));applicant.token=current;
    assert.equal((await request(applicant,'farms','POST',{name:'Unauthorized',district:'Multan',province:'Punjab'})).status,403);
    const hidden=(await pg.query("INSERT INTO agripak.fields(farm_id,name,area_ha) VALUES ($1,'Private field',1) RETURNING id",[farm.id])).rows[0];
    assert.deepEqual((await (await request(applicant,fieldsPath)).json()).map(row=>row.id),[field.id]);
    assert.equal((await request(applicant,fieldsPath+'/'+hidden.id)).status,404);
    assert.equal((await request(applicant,path+'/finances')).status,403);
    assert.equal((await decision({action:'suspend'})).status,201);
    assert.equal((await request(applicant,fieldsPath)).status,403);
    assert.equal((await decision({action:'restore'})).status,201);
    assert.equal((await request(applicant,fieldsPath)).status,200);
    assert.equal((await decision({action:'edit',role:'accountant',farmIds:[farm.id]})).status,201);
    assert.equal((await request(applicant,path+'/finances')).status,200);
    assert.equal((await request(applicant,fieldsPath,'POST',payload)).status,403);
    assert.equal((await request(applicant,path+'/finances/budgets/'+randomUUID()+'/actions','POST',{action:'approve'})).status,403);
    assert.equal((await (await request(owner,'team')).json()).audit.length,4);
    if(process.env.AGRIPAK_TEAM_BROWSER==='1') {
      const {verifyTeamBrowser}=await import('./team-browser-fixture.mjs');
      const pending=await fixture('Awaiting');
      await verifyTeamBrowser(address,project,[owner,applicant,pending].map(actor=>({token:actor.token,user:accepted.get(actor.token)})));
    }
  });
});
