import type { TLSSocket } from 'node:tls';
import { MigrationExecutor } from 'typeorm';
import type { DataSource, QueryRunner } from 'typeorm';
import { createDataSource, DatabaseConfigurationError, migrationNames, safeDatabaseError } from './data-source.js';
import { entities } from './entities.js';

async function migrate(source: DataSource): Promise<void> {
  const runner = source.createQueryRunner();
  try {
    await runner.startTransaction();
    await runner.query("SELECT pg_advisory_xact_lock(hashtext('agripak.schema_migrations'))");
    const [state] = await runner.query(
      "SELECT to_regnamespace('agripak') IS NOT NULL AS present, to_regclass('agripak.schema_migrations') IS NOT NULL AS managed",
    ) as [{ present: boolean; managed: boolean }];
    if (state.present && !state.managed) {
      throw new DatabaseConfigurationError('The agripak schema already exists without migration history. No changes were applied.');
    }
    if (!state.present) {
      await runner.query('CREATE SCHEMA agripak');
      await runner.query('REVOKE ALL ON SCHEMA agripak FROM PUBLIC');
    }

    const executor = new MigrationExecutor(source, runner);
    // The outer transaction also protects schema creation and the history table.
    executor.transaction = 'none';
    const applied = await executor.executePendingMigrations();
    await runner.commitTransaction();
    console.log(applied.length ? `Applied: ${applied.map(({ name }) => name).join(', ')}` : 'No pending migrations.');
  } catch (error) {
    if (runner.isTransactionActive) await runner.rollbackTransaction();
    throw error;
  } finally {
    await runner.release();
  }
}

async function migrationStatus(source: DataSource): Promise<boolean> {
  const [history] = await source.query("SELECT to_regclass('agripak.schema_migrations') IS NOT NULL AS present") as [{ present: boolean }];
  const applied = history.present
    ? await source.query('SELECT name FROM agripak.schema_migrations ORDER BY id') as { name: string }[]
    : [];
  const names = new Set(applied.map(({ name }) => name));
  for (const migration of source.migrations) {
    console.log(`${names.has(migration.constructor.name) ? 'Applied' : 'Pending'}: ${migration.constructor.name}`);
  }
  return migrationNames.every((name) => names.has(name));
}

async function verify(source: DataSource, runner: QueryRunner): Promise<void> {
  const client = await runner.connect() as { connection?: { stream?: TLSSocket } };
  const tls = client.connection?.stream;
  if (!tls?.encrypted || !tls.authorized) {
    throw new DatabaseConfigurationError('The active PostgreSQL client socket is not verified TLS.');
  }
  console.log(`PostgreSQL connection verified via ${tls.getProtocol()} with certificate authorization.`);
  const [sessionTls] = await runner.query(
    'SELECT ssl, version FROM pg_stat_ssl WHERE pid = pg_backend_pid()',
  ) as [{ ssl: boolean; version: string | null }?];
  console.log(`PostgreSQL-side session TLS: ${sessionTls?.ssl ? sessionTls.version : 'not active'}.`);
  if (!await migrationStatus(source)) throw new DatabaseConfigurationError('One or more required migrations are pending.');

  const tables = await runner.query(`
    SELECT c.relname AS name, c.relrowsecurity AS rls,
      EXISTS (
        SELECT FROM pg_roles r
        WHERE r.rolname IN ('anon', 'authenticated', 'service_role', 'authenticator')
          AND (has_schema_privilege(r.oid, n.oid, 'USAGE') OR has_table_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,DELETE'))
      ) AS api_access,
      EXISTS (
        SELECT FROM aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) acl
        WHERE acl.grantee = 0
      ) AS public_access
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'agripak' AND c.relkind = 'r' ORDER BY c.relname
  `) as { name: string; rls: boolean; api_access: boolean; public_access: boolean }[];
  const columns = await runner.query(`
    SELECT table_name, array_agg(column_name::text ORDER BY column_name) AS names
    FROM information_schema.columns WHERE table_schema = 'agripak' GROUP BY table_name
  `) as { table_name: string; names: string[] }[];
  const columnNames = new Map(columns.map(({ table_name, names }) => [table_name, names.join(',')]));
  const tableMap = new Map(tables.map((table) => [table.name, table]));
  for (const { options } of entities) {
    const table = tableMap.get(options.name);
    if (!table?.rls || table.api_access || table.public_access
      || columnNames.get(options.name) !== Object.keys(options.columns).sort().join(',')) {
      throw new DatabaseConfigurationError(`Security or column verification failed for ${options.name}.`);
    }
  }
  const history = tableMap.get('schema_migrations');
  for(const name of ['team_config','team_accounts','team_fields','team_audit','team_mail']) {
    const table=tableMap.get(name);
    if(!table?.rls||table.api_access||table.public_access) throw new DatabaseConfigurationError(`Team table security verification failed for ${name}.`);
  }
  if (!history || history.api_access || history.public_access) {
    throw new DatabaseConfigurationError('Migration history privileges could not be verified.');
  }

  const foreignKeys = await runner.query(`
    SELECT origin.relname AS origin, target_ns.nspname AS target_schema, target.relname AS target,
      ARRAY(SELECT a.attname::text FROM unnest(f.conkey) WITH ORDINALITY k(num, position)
        JOIN pg_attribute a ON a.attrelid = f.conrelid AND a.attnum = k.num ORDER BY k.position) AS origin_columns,
      ARRAY(SELECT a.attname::text FROM unnest(f.confkey) WITH ORDINALITY k(num, position)
        JOIN pg_attribute a ON a.attrelid = f.confrelid AND a.attnum = k.num ORDER BY k.position) AS target_columns
    FROM pg_constraint f
    JOIN pg_class origin ON origin.oid = f.conrelid
    JOIN pg_class target ON target.oid = f.confrelid
    JOIN pg_namespace target_ns ON target_ns.oid = target.relnamespace
    WHERE f.connamespace = 'agripak'::regnamespace AND f.contype = 'f' AND f.convalidated
  `) as { origin: string; target_schema: string; target: string; origin_columns: string[]; target_columns: string[] }[];
  const keySignature = (origin: string, target: string, columns: string[], references: string[]) =>
    `${origin}(${columns.join(',')}) → ${target}(${references.join(',')})`;
  const actualKeys = new Set(foreignKeys.map((key) =>
    keySignature(key.origin, `${key.target_schema}.${key.target}`, key.origin_columns, key.target_columns)));
  const expectedKeys = ['user_profiles(id) → auth.users(id)', ...entities.flatMap(({ options }) =>
    (options.foreignKeys ?? []).map((key) => keySignature(
      options.name, `agripak.${String(key.target)}`, key.columnNames, key.referencedColumnNames,
    )))];
  if (expectedKeys.some((key) => !actualKeys.has(key))) {
    throw new DatabaseConfigurationError('One or more expected validated foreign keys are missing.');
  }

  const constraints = await runner.query(`
    SELECT contype AS kind, count(*)::int AS count FROM pg_constraint
    WHERE connamespace = 'agripak'::regnamespace GROUP BY contype ORDER BY contype
  `) as { kind: string; count: number }[];
  const counts = new Map(constraints.map(({ kind, count }) => [kind, count]));
  const expectedForeignKeys = 1 + entities.reduce((sum, entity) => sum + (entity.options.foreignKeys?.length ?? 0), 0);
  if ((counts.get('f') ?? 0) < expectedForeignKeys || (counts.get('p') ?? 0) < entities.length + 1 || !counts.get('c')) {
    throw new DatabaseConfigurationError('Expected primary keys, foreign keys or checks are missing.');
  }
  console.log(`${entities.length} application tables verified: ${entities.map(({ options }) => options.name).join(', ')}`);
  console.log(`Verified private migration history and constraints: ${JSON.stringify(constraints)}`);
}

async function main(): Promise<void> {
  const command = process.argv[2];
  const source = createDataSource();
  await source.initialize();
  try {
    switch (command) {
      case 'migrate': await migrate(source); break;
      case 'status': await migrationStatus(source); break;
      case 'verify': {
        const runner = source.createQueryRunner();
        try {
          await verify(source, runner);
        } finally {
          await runner.release();
        }
        break;
      }
      default: throw new DatabaseConfigurationError('Expected migrate, status or verify.');
    }
  } finally {
    await source.destroy();
  }
}

void main().catch((error: unknown) => {
  console.error(safeDatabaseError(error));
  process.exitCode = 1;
});
