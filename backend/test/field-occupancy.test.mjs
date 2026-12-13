import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { ValidationPipe, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { FarmsModule } from '../dist/farms/farms.module.js';
import { ApplicationDatabase } from '../dist/database/database.module.js';
import { createDataSource, safeDatabaseError } from '../dist/database/data-source.js';

const rectangle = (west, south, east, north) => ({
  type: 'Polygon', coordinates: [[[west,south],[east,south],[east,north],[west,north],[west,south]]],
});

test('isolated PostGIS registrations, privacy and row preservation', {timeout: 60000}, async () => {
  // Use the actual PostGIS server with a disposable schema. Never write to application records.
  const source = createDataSource();
  const scratch = 'agripak_occupancy_test_' + randomUUID().replace(/-/g,'');
  const qualify = sql => sql.replaceAll('agripak.', scratch + '.');
  let app;
  let createdSchema = false;
  const originalFetch = globalThis.fetch;
  try {
    await source.initialize();
    await source.query('CREATE SCHEMA ' + scratch);
    createdSchema = true;
    await source.query(qualify(`
      CREATE TABLE agripak.farms(id uuid PRIMARY KEY, name text NOT NULL,
        district text DEFAULT 'Fixture district', province text DEFAULT 'Punjab');
      CREATE TABLE agripak.user_profiles(id uuid PRIMARY KEY, display_name text NOT NULL);
      CREATE TABLE agripak.farm_memberships(farm_id uuid NOT NULL, user_id uuid NOT NULL, role text NOT NULL);
      CREATE TABLE agripak.fields(
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), farm_id uuid NOT NULL REFERENCES agripak.farms(id),
        name text NOT NULL, area_ha numeric(12,4) NOT NULL, soil_notes text, boundary_geojson jsonb,
        UNIQUE(farm_id,name)
      );
    `));
    const [farmA, farmB, ownerA, ownerB, worker, legacyA, legacyB] = Array.from({length:7}, () => randomUUID());
    const query = (sql, args) => source.query(qualify(sql), args);
    await query("INSERT INTO agripak.farms(id,name) VALUES ($1,'Fixture Farm A'),($2,'Fixture Farm B')",[farmA,farmB]);
    await query("INSERT INTO agripak.farm_memberships VALUES ($1,$2,'owner'),($3,$4,'owner'),($1,$5,'worker'),($3,$2,'manager')",[farmA,ownerA,farmB,ownerB,worker]);
    const oldShape = rectangle(70, 29, 70.02, 29.02);
    await query("INSERT INTO agripak.fields VALUES ($1,$2,'Legacy A',12,'private fixture note',$5),($3,$4,'Legacy B',12,NULL,$5)",
      [legacyA,farmA,legacyB,farmB,JSON.stringify(oldShape)]);
    const legacySnapshot = await query("SELECT * FROM agripak.fields ORDER BY id");
    await query(await readFile(new URL('../database/0004-field-occupancy.sql', import.meta.url), 'utf8'));

    class FixtureModule {}
    Module({ imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), FarmsModule] })(FixtureModule);
    app = await NestFactory.create(FixtureModule, { logger: false });
    const config = app.get(ConfigService);
    const provider = 'https://isolated-phase51.invalid';
    config.set('SUPABASE_URL', provider);
    config.set('SUPABASE_PUBLISHABLE_KEY','fixture-only');
    app.get(ApplicationDatabase).run = operation => source.transaction(manager => operation({query: (sql,args) => manager.query(qualify(sql), args)}));
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    app.setGlobalPrefix('api');
    app.enableCors({ origin: /^http:\/\/127\.0\.0\.1:\d+$/ });
    await app.listen(0,'127.0.0.1');
    const base = await app.getUrl();
    const verified = new Map();
    globalThis.fetch = (url, options) => {
      assert.equal(url, provider + '/auth/v1/user');
      const user = verified.get(options.headers.Authorization.slice(7));
      return Promise.resolve(Response.json(user ?? {}, {status: user ? 200 : 401}));
    };
    const auth = id => {
      const claims = {sub:id, aud:'authenticated', role:'authenticated', iss:provider + '/auth/v1', exp: Math.floor(Date.now()/1000)+120};
      const token = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url') + '.' +
        Buffer.from(JSON.stringify(claims)).toString('base64url') + '.' + randomUUID();
      verified.set(token, {id,email:'fixture@example.invalid',email_confirmed_at:'2020-01-01'});
      return token;
    };
    const [actorA, actorB, workerActor] = [ownerA,ownerB,worker].map(auth);
    const request = (token, path, method='GET', body) => originalFetch(base + '/api/' + path, {
      method, headers:{'content-type':'application/json', ...(token ? {authorization:'Bearer '+token} : {})}, body:body && JSON.stringify(body),
    });
    const fields = id => 'farms/' + id + '/fields';
    const viewport = 'field-occupancy?west=69&south=28&east=73&north=33';
    assert.equal((await request(null,viewport)).status,401);
    assert.equal((await request(actorB,viewport + '&farmId=' + farmA)).status,404);
    const claims = (await (await request(actorB,viewport + '&farmId=' + farmB)).json()).claims;
    assert.equal(claims.length,2);
    assert.deepEqual(Object.keys(claims[0]).sort(),['boundary','farmName','label','selectedFarm','status']);
    assert.ok(claims.every(claim => claim.status === 'review'));
    const outline = rectangle(71,30,71.02,30.02);
    const first = await request(actorA,fields(farmA),'POST',{name:'Primary',boundary:outline});
    assert.equal(first.status,201);
    const {id: primary} = await first.json();
    for (const boundary of [
      outline, rectangle(71.01,30.01,71.03,30.03), rectangle(71.005,30.005,71.01,30.01),
      rectangle(70.99,29.99,71.04,30.04),
    ]) {
      const response = await request(actorB,fields(farmB),'POST',{name:'Overlap',boundary});
      assert.equal(response.status,409);
      assert.match((await response.json()).message,/Fixture Farm A/);
    }
    const cross = rectangle(71.01,30.01,71.03,30.03);
    const preview = await request(actorB,'farms/'+farmB+'/occupancy-check','POST',{boundary:cross});
    assert.equal(preview.status,201);
    assert.equal((await preview.json()).conflicts[0].overlap.type,'Polygon');
    assert.equal((await request(actorB,'farms/'+farmB+'/occupancy-check','POST',{boundary:outline,fieldId:primary})).status,404);
    assert.equal((await request(actorB,fields(farmA)+'/'+primary,'PATCH',{boundary:outline})).status,404);
    assert.equal((await request(workerActor,fields(farmA)+'/'+primary,'PATCH',{boundary:outline})).status,403);
    const adjacent = await request(actorB,fields(farmB),'POST',{name:'Adjoining',boundary:rectangle(71.02,30,71.04,30.02)});
    assert.equal(adjacent.status,201);
    const {id: adjoining} = await adjacent.json();
    assert.equal((await request(actorB,fields(farmB)+'/'+adjoining,'PATCH',{boundary:cross})).status,409);
    assert.equal((await request(actorB,fields(farmB)+'/'+adjoining,'PATCH',{boundary:rectangle(71.02,30,71.05,30.02)})).status,200);

    const runner1 = source.createQueryRunner();
    const runner2 = source.createQueryRunner();
    let second;
    try {
      await Promise.all([runner1.connect(),runner2.connect()]);
      await Promise.all([runner1.startTransaction(),runner2.startTransaction()]);
      const [{pid: secondPid}] = await runner2.query('SELECT pg_backend_pid() AS pid');
      const insert = qualify('INSERT INTO agripak.fields (farm_id,name,area_ha,boundary_geojson) VALUES ($1,$2,5,$3)');
      const race = JSON.stringify(rectangle(72,31,72.03,31.03));
      await runner1.query(insert,[farmA,'Concurrent A',race]);
      second = runner2.query(insert,[farmB,'Concurrent B',race]).then(()=>null, error=>error);
      let blocked = false;
      for (let i=0; i<30 && !blocked; i++) {
        const [row] = await source.query('SELECT cardinality(pg_blocking_pids($1)) > 0 AS blocked',[secondPid]);
        blocked = row.blocked;
        if (!blocked) await delay(75);
      }
      assert.equal(blocked,true);
      await runner1.commitTransaction();
      assert.equal((await second)?.constraint,'field_boundary_occupancy');
      await runner2.rollbackTransaction();
    } finally {
      if (runner1.isTransactionActive) await runner1.rollbackTransaction();
      await second;
      if (runner2.isTransactionActive) await runner2.rollbackTransaction();
      await Promise.all([runner1.release(),runner2.release()]);
    }
    assert.deepEqual(await query('SELECT * FROM agripak.fields WHERE id IN ($1,$2) ORDER BY id',[legacyA,legacyB]),legacySnapshot);
    if (process.env.AGRIPAK_OCCUPANCY_BROWSER === '1') {
      const { verifyOccupancyMap } = await import('./occupancy-browser-fixture.mjs');
      await verifyOccupancyMap(base, provider, actorA, verified.get(actorA));
    }
  } catch (error) {
    if (error instanceof assert.AssertionError || error?.name === 'TimeoutError' ||
        error?.stack?.includes('occupancy-browser-fixture.mjs')) throw error;
    throw new Error(safeDatabaseError(error));
  } finally {
    globalThis.fetch = originalFetch;
    try { await app?.close(); }
    finally {
      try {
        if (createdSchema && /^agripak_occupancy_test_[a-f0-9]{32}$/.test(scratch)) {
          await source.query('DROP SCHEMA ' + scratch + ' CASCADE');
        }
      } finally { if (source.isInitialized) await source.destroy(); }
    }
  }
});
