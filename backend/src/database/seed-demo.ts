import { createHash } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { createDataSource, DatabaseConfigurationError, safeDatabaseError } from './data-source.js';

const crops = [
  { code: 'wheat', name: 'Wheat', field: 'Canal West', hectares: '4.25', season: 'rabi', start: '2026-11-15', end: '2027-04-20' },
  { code: 'rice', name: 'Rice', field: 'Lowland East', hectares: '3.80', season: 'kharif', start: '2026-06-22', end: '2026-10-28' },
  { code: 'cotton', name: 'Cotton', field: 'South Loam', hectares: '5.10', season: 'kharif', start: '2026-05-20', end: '2026-10-25' },
  { code: 'maize', name: 'Maize', field: 'Tube Well North', hectares: '2.60', season: 'kharif', start: '2026-07-12', end: '2026-10-25' },
  { code: 'sugarcane', name: 'Sugarcane', field: 'Main Canal Strip', hectares: '6.00', season: 'annual', start: '2026-02-20', end: '2027-02-18' },
];

const seasons = [
  { code: 'rabi', name: 'Rabi 2026–27', start: '2026-10-01', end: '2027-04-30' },
  { code: 'kharif', name: 'Kharif 2026', start: '2026-05-01', end: '2026-11-30' },
  { code: 'annual', name: 'Sugarcane 2026–27', start: '2026-02-01', end: '2027-03-31' },
];

function demoId(userId: string, name: string): string {
  const bytes = createHash('sha256').update(`agripak-demo-v1/${userId}/${name}`).digest();
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.subarray(0, 16).toString('hex');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

async function seedFarm(db: EntityManager, userId: string): Promise<void> {
  const farmId = demoId(userId, 'farm');
  const created: { id: string }[] = await db.query(
    `INSERT INTO agripak.farms (id, name, district, province)
     VALUES ($1, 'Chenab Canal Demo Farm', 'Faisalabad', 'Punjab') ON CONFLICT (id) DO NOTHING RETURNING id`, [farmId],
  );
  if (created.length) {
    await db.query("INSERT INTO agripak.user_profiles (id, display_name) VALUES ($1, 'AgriPak Demo Operator') ON CONFLICT (id) DO NOTHING", [userId]);
    await db.query("INSERT INTO agripak.farm_memberships (farm_id, user_id, role) VALUES ($1, $2, 'owner')", [farmId, userId]);
  } else {
    const owners: unknown[] = await db.query(
      "SELECT 1 FROM agripak.farm_memberships WHERE farm_id = $1 AND user_id = $2 AND role = 'owner' FOR UPDATE",
      [farmId, userId],
    );
    if (!owners.length) throw new DatabaseConfigurationError('A demo farm already exists without the designated user as owner.');
  }

  for (const season of seasons) {
    await db.query(
      'INSERT INTO agripak.growing_seasons (id, farm_id, name, starts_on, ends_on) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING',
      [demoId(userId, season.code), farmId, season.name, season.start, season.end],
    );
  }
  for (const crop of crops) {
    const fieldId = demoId(userId, `field/${crop.code}`);
    await db.query(`INSERT INTO agripak.crop_types (code, name) SELECT $1, $2 WHERE NOT EXISTS
      (SELECT 1 FROM agripak.crop_types WHERE farm_id IS NULL AND code=$1)
      ON CONFLICT (code) WHERE farm_id IS NULL DO NOTHING`, [crop.code, crop.name]);
    await db.query(
      'INSERT INTO agripak.fields (id, farm_id, name, area_ha) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING',
      [fieldId, farmId, crop.field, crop.hectares],
    );
    await db.query(
      `INSERT INTO agripak.crop_cycles (id, farm_id, field_id, season_id, crop_type_id, starts_on, ends_on)
       SELECT $1, $2, $3, $4, id, $5, $6 FROM agripak.crop_types WHERE code = $7 AND farm_id IS NULL ON CONFLICT (id) DO NOTHING`, 
      [demoId(userId, `cycle/${crop.code}`), farmId, fieldId, demoId(userId, crop.season), crop.start, crop.end, crop.code],
    );
  }
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV !== 'development') throw new DatabaseConfigurationError('Demo seeding requires NODE_ENV=development.');
  const group = ['DEMO_OWNER_ID', 'DEMO_MANAGER_ID', 'DEMO_WORKER_ID'].map(key => process.env[key]?.trim().toLowerCase() || '');
  const grouped = group.some(Boolean);
  if (grouped && (group.some(id => !id) || new Set(group).size !== 3)) {
    throw new DatabaseConfigurationError('Designate three distinct demo users for the owner, manager and worker roles.');
  }
  const userIds = grouped ? group : [...new Set((process.env.DEMO_USER_IDS ?? '').split(',').map((id) => id.trim().toLowerCase()).filter(Boolean))].sort();
  if (!userIds.length || userIds.some((id) => !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(id))) {
    throw new DatabaseConfigurationError('DEMO_USER_IDS must list one or more explicitly designated Supabase Auth UUIDs.');
  }
  const source = await createDataSource().initialize();
  try {
    await source.transaction(async (db) => {
      const users: { id: string }[] = await db.query('SELECT id FROM auth.users WHERE id = ANY($1::uuid[]) AND email_confirmed_at IS NOT NULL FOR KEY SHARE', [userIds]);
      if (users.length !== userIds.length) {
        throw new DatabaseConfigurationError('Some designated demo users do not exist in Supabase Auth. No demo data was inserted.');
      }
      if (grouped) {
        const [owner, manager, worker] = group;
        await seedFarm(db, owner);
        for (const [user, role] of [[manager, 'manager'], [worker, 'worker']]) {
          await db.query('INSERT INTO agripak.user_profiles(id,display_name) VALUES ($1,$2) ON CONFLICT(id) DO NOTHING', [user, 'Demo ' + role]);
          const farm = demoId(owner, 'farm');
          await db.query('INSERT INTO agripak.farm_memberships(farm_id,user_id,role) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [farm, user, role]);
          const [member] = await db.query('SELECT role FROM agripak.farm_memberships WHERE farm_id=$1 AND user_id=$2 FOR SHARE', [farm, user]);
          if (member?.role !== role) throw new DatabaseConfigurationError('Existing demo membership has a different role. Seed rolled back.');
          if (role === 'worker') {
            await db.query(`INSERT INTO agripak.workers(farm_id,worker_code,display_name)
              SELECT $1,'auth:' || id::text,display_name FROM agripak.user_profiles WHERE id=$2
              ON CONFLICT (farm_id,worker_code) DO NOTHING`, [farm, user]);
          }
        }
      } else {
        for (const userId of userIds) await seedFarm(db, userId);
      }
    });
    console.log(`Demo data prepared for ${userIds.length} designated user(s).`);
  } finally {
    await source.destroy();
  }
}

void main().catch((error: unknown) => {
  console.error(safeDatabaseError(error));
  process.exitCode = 1;
});
