import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {TeamMail} from '../dist/auth/team-mail.js';
import {TeamAccess1796900000015} from '../dist/database/team-migration.js';

test('team migration binds the verified configured UUID on a clean database',async t=>{
  const db=await PGlite.create();
  const previousEmail=process.env.AGRIPAK_OWNER_EMAIL;
  const previousId=process.env.AGRIPAK_OWNER_ID;
  t.after(async ()=>{
    if(previousEmail===undefined)delete process.env.AGRIPAK_OWNER_EMAIL;
    else process.env.AGRIPAK_OWNER_EMAIL=previousEmail;
    if(previousId===undefined)delete process.env.AGRIPAK_OWNER_ID;
    else process.env.AGRIPAK_OWNER_ID=previousId;
    await db.close();
  });
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE authenticator;
    CREATE SCHEMA auth; CREATE SCHEMA agripak;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,
      created_at timestamptz DEFAULT now(),is_anonymous boolean DEFAULT false,raw_user_meta_data jsonb);`);
  await db.exec(await readFile(new URL('../database/0001-foundation.sql',import.meta.url),'utf8'));
  const owner=randomUUID();
  const other=randomUUID();
  await db.query("INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ($1,'owner@example.invalid',now())",[owner]);
  process.env.AGRIPAK_OWNER_EMAIL='owner@example.invalid';
  const migration=new TeamAccess1796900000015();
  const apply=()=>db.transaction(tx=>migration.up({
    query:async (sql,args)=>args?(await tx.query(sql,args)).rows:await tx.exec(sql),
  }));
  process.env.AGRIPAK_OWNER_ID=other;
  await assert.rejects(apply,/Permanent owner verification failed/);
  process.env.AGRIPAK_OWNER_ID=owner;
  await apply();
  assert.deepEqual((await db.query('SELECT owner_id FROM agripak.team_config')).rows,[{owner_id:owner}]);

  await db.query("INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ($1,'applicant@example.invalid',now())",[other]);
  assert.deepEqual((await db.query('SELECT user_id,status FROM agripak.team_accounts')).rows,[{user_id:other,status:'pending'}]);
  assert.deepEqual((await db.query('SELECT target,kind,status FROM agripak.team_mail')).rows,[{target:other,kind:'pending',status:'queued'}]);
  await db.query("INSERT INTO agripak.user_profiles(id,display_name) VALUES($1,'Fixture owner')",[owner]);
  const [{id:farm}]=(await db.query("INSERT INTO agripak.farms(name,district,province) VALUES('Fixture farm','Multan','Punjab') RETURNING id")).rows;
  await db.query("INSERT INTO agripak.farm_memberships(farm_id,user_id,role) VALUES($1,$2,'owner')",[farm,owner]);
  await assert.rejects(db.query("INSERT INTO agripak.farm_memberships(farm_id,user_id,role) VALUES($1,$2,'owner')",[farm,other]),/Only the permanent owner/);
});

test('outbox sends pending notices to the configured owner and decisions to the applicant',async t=>{
  const config=new Map([
    ['AGRIPAK_OWNER_EMAIL',' owner@example.invalid '],['AGRIPAK_OWNER_ID',randomUUID()],
    ['RESEND_API_KEY','fixture-token'],['TEAM_EMAIL_FROM','notices@example.invalid'],['TEAM_APP_URL','https://app.example.invalid'],
  ]);
  const outbox=['pending','approved'].map(kind=>({
    id:randomUUID(),kind,payload:{role:'manager'},attempts:1,email:'applicant@example.invalid',
    registered_at:'2026-12-13T00:00:00Z',display_name:'Fixture applicant',
  }));
  const delivered=[];
  const payloads=[];
  const db={run:work=>work({query:async(sql,args)=>{
    if(sql.includes('WITH candidate'))return [outbox.shift()];
    if(args)delivered.push(args[1]);
    return [];
  }})};
  t.mock.method(globalThis,'fetch',async (_url,options)=>{
    payloads.push(JSON.parse(options.body));
    return Response.json({id:randomUUID()});
  });
  let send;
  t.mock.method(globalThis,'setInterval',callback=>{
    send=callback;
    return {unref(){}};
  });
  const mail=new TeamMail(db,{get:key=>config.get(key),getOrThrow:key=>config.get(key)});
  mail.onModuleInit();
  assert.equal(typeof send,'function');
  const runQueuedDelivery=async()=>{
    send();
    await new Promise(resolve=>setImmediate(resolve));
  };
  await runQueuedDelivery();
  await runQueuedDelivery();
  assert.deepEqual(payloads.map(payload=>payload.to),[['owner@example.invalid'],['applicant@example.invalid']]);
  assert.match(payloads[0].text,/\/dashboard\/team/);
  assert.match(payloads[1].text,/\/login/);
  assert.deepEqual(delivered,['sent','sent']);
});
