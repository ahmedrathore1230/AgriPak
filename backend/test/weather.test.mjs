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

test('weather parsing, cache, farm authorization and notification deduplication', {timeout:60000}, async t => {
  const pg = await PGlite.create();
  let app;
  const originalFetch = globalThis.fetch;
  t.after(async () => { globalThis.fetch = originalFetch; await app?.close(); await pg.close(); });
  await pg.exec('CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY); CREATE SCHEMA agripak;');
  for (const file of ['0001-foundation.sql','0002-optional-field-boundary.sql','0003-field-soil.sql','0005-crop-scheduling.sql','0006-crop-codes.sql','0007-farm-resources.sql','0008-resource-details.sql','0009-resource-identities.sql','0010-resource-requests.sql','0011-production-finance.sql','0012-weather.sql']) {
    await pg.exec(await readFile(new URL('../database/' + file, import.meta.url), 'utf8'));
  }
  class FixtureModule {}
  Module({ imports:[ConfigModule.forRoot({isGlobal:true,ignoreEnvFile:true}),FarmsModule] })(FixtureModule);
  app = await NestFactory.create(FixtureModule,{logger:false});
  const authOrigin = 'https://isolated-weather.invalid';
  app.get(ConfigService).set('SUPABASE_URL', authOrigin);
  app.get(ConfigService).set('SUPABASE_PUBLISHABLE_KEY','fixture');
  app.get(ApplicationDatabase).run = operation => pg.transaction(tx => operation({query:async (sql,params)=>(await tx.query(sql,params)).rows}));
  app.useGlobalPipes(new ValidationPipe({ transform:true,whitelist:true,forbidNonWhitelisted:true }));
  app.setGlobalPrefix('api');
  app.enableCors({origin:/^http:\/\/127\.0\.0\.1:\d+$/});
  await app.listen(0,'127.0.0.1');
  const base = await app.getUrl();
  const authentic = new Map();
  let providerCalls=0, unavailable=false;
  globalThis.fetch = (url, options) => {
    if (url.startsWith('https://api.open-meteo.com/')) {
      providerCalls++;
      return Promise.resolve(unavailable ? new Response('',{status:503}) : Response.json(provider));
    }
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


  // Use lightweight coordinate functions in the isolated fixture. Production uses PostGIS ST_PointOnSurface.
  await pg.exec(`CREATE SCHEMA extensions;
    CREATE FUNCTION agripak.occupancy_geometry(shape jsonb) RETURNS jsonb LANGUAGE sql AS $$ SELECT shape $$;
    CREATE FUNCTION extensions.st_pointonsurface(shape jsonb) RETURNS jsonb LANGUAGE sql AS $$ SELECT shape $$;
    CREATE FUNCTION extensions.st_x(shape jsonb) RETURNS float8 LANGUAGE sql AS $$ SELECT (shape->'coordinates'->0->0->>0)::float8 $$;
    CREATE FUNCTION extensions.st_y(shape jsonb) RETURNS float8 LANGUAGE sql AS $$ SELECT (shape->'coordinates'->0->0->>1)::float8 $$;`);
  const shape = (longitude,latitude)=>({type:'Polygon',coordinates:[[[longitude,latitude],[longitude+.003,latitude],
    [longitude+.003,latitude+.003],[longitude,latitude+.003],[longitude,latitude]]]});
  const field = await json(owner,path+'/fields','POST',{name:'Canal weather field',boundary:shape(73.11,32.18)},201);
  const second = await json(owner,path+'/fields','POST',{name:'Orchard weather field',boundary:shape(73.31,32.32)},201);
  const foreignField = await json(outsider,'farms/'+other.id+'/fields','POST',{name:'Foreign weather field',boundary:shape(74.11,32.18)},201);
  const { parseForecast, risks, defaultThresholds } = await import('../dist/farms/weather-model.js');
  const hour = Math.floor(Date.now()/3600000)*3600000;
  const local = shift => new Date(hour+(shift+5)*3600000).toISOString().slice(0,16);
  const day = local(0).slice(0,10);
  const provider = {timezone:'Asia/Karachi',utc_offset_seconds:18000,
    current:{time:local(0),interval:900,temperature_2m:26,weather_code:0,is_day:1},
    hourly:{time:Array.from({length:48},(_,index)=>local(index)),temperature_2m:[26,25,24,21,20,20,19],
      precipitation_probability:[75,75,75,85,85],weather_code:[0,0,0,61,61],is_day:[1,1,1,1,1],wind_speed_10m:[6,7,8,18],
      soil_moisture_3_to_9cm:[.12,.12,.12,.18]},
    daily:{time:Array.from({length:7},(_,index)=>local(index*24).slice(0,10)),temperature_2m_max:[28,27],
      temperature_2m_min:[18,17],weather_code:[0,61],sunrise:[day+'T06:15'],sunset:[day+'T18:15']}};
  const parsed = parseForecast(provider);
  assert.equal(parsed.hourly[3].weather_code,61);
  assert.equal(parsed.daily.length,7);
  assert.equal(parsed.current.relative_humidity_2m,null);
  assert.throws(()=>parseForecast({}));
  assert.deepEqual(risks(parsed.hourly,'irrigation',defaultThresholds).map(alert=>alert.event),['rain','dry']);
  const schedule = await json(owner,path+'/activities','POST',{fieldId:field.id,startsAt:instant(1),endsAt:instant(3),kind:'irrigation',status:'planned'},201);
  const route=path+'/weather?field='+field.id;
  assert.equal((await request(null,route)).status,401);
  assert.equal((await request(outsider,route)).status,404);
  assert.equal((await request(owner,path+'/weather?field='+foreignField.id)).status,404);
  const reports=await Promise.all([json(owner,route),json(owner,route)]);
  assert.equal(providerCalls,1);
  assert.equal(reports[0].weather.current.temperature_2m,26);
  assert.equal(reports[0].weather.timezone,'Asia/Karachi');
  assert.equal(reports[0].site.fieldName,'Canal weather field');
  assert.notEqual((await json(owner,path+'/weather?field='+second.id)).site.latitude,reports[0].site.latitude);
  const notices=await json(owner,'notifications');
  assert.equal(notices.entries.length,2);
  assert.equal(notices.entries[0].activityId,schedule.id);
  assert.equal(notices.unread,2);
  assert.equal((await request(outsider,'notifications/'+notices.entries[0].id,'PATCH',{read:true})).status,404);
  await json(owner,'notifications/'+notices.entries[0].id,'PATCH',{read:true});
  assert.equal((await json(owner,'notifications')).unread,1);
  await json(owner,'notifications/'+notices.entries[0].id,'PATCH',{read:false});
  const refresh=path+'/weather/refresh?field='+field.id;
  unavailable=true;
  const saved=await json(owner,refresh,'POST',undefined,201);
  assert.equal(saved.stale,true);
  assert.equal(saved.weather.current.temperature_2m,26);
  assert.equal((await json(owner,refresh,'POST',undefined,201)).refreshLimited,true);
  assert.equal(providerCalls,4);
  if(process.env.AGRIPAK_WEATHER_BROWSER==='1') {
    unavailable=false;
    await pg.query("INSERT INTO agripak.farm_memberships(farm_id,user_id,role) VALUES($1,$2,'manager')",[other.id,owner.id]);
    const {verifyWeather}=await import('./weather-browser-fixture.mjs');
    await verifyWeather(base,authOrigin,owner.token,authentic.get(owner.token),farm.id,other.id);
  }
});
