import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { DataSource } from 'typeorm';
import { entities } from './entities.js';
import { OptionalFieldBoundary1796900000001 } from './field-boundary-migration.js';
import { FieldSoil1796900000002 } from './field-soil-migration.js';
import { FieldOccupancy1796900000003 } from './field-occupancy-migration.js';
import { CropScheduling1796900000004 } from './crop-schedule-migration.js';
import { CropCodes1796900000005 } from './crop-code-migration.js';
import { FarmResources1796900000006 } from './farm-resources-migration.js';
import { AgriPakFoundation1796900000000 } from './initial-migration.js';

export class DatabaseConfigurationError extends Error {}
import { ResourceDetails1796900000007 } from './resource-details-migration.js';
import { ResourceIdentities1796900000008 } from './resource-identities-migration.js';
import { ResourceRequests1796900000009 } from './resource-requests-migration.js';
import { ProductionFinance1796900000010 } from './production-finance-migration.js';
import { WeatherIntelligence1796900000011 } from './weather-migration.js';
import { Copilot1796900000012 } from './copilot-migration.js';
import { CopilotGrounding1796900000013 } from './copilot-grounding-migration.js';
import { CropIntelligence1796900000014 } from './crop-intelligence-migration.js';
import { TeamAccess1796900000015 } from './team-migration.js';

const migrations = [AgriPakFoundation1796900000000, OptionalFieldBoundary1796900000001, FieldSoil1796900000002, FieldOccupancy1796900000003, CropScheduling1796900000004, CropCodes1796900000005, FarmResources1796900000006, ResourceDetails1796900000007, ResourceIdentities1796900000008, ResourceRequests1796900000009, ProductionFinance1796900000010, WeatherIntelligence1796900000011];
migrations.push(Copilot1796900000012,CopilotGrounding1796900000013,CropIntelligence1796900000014);
migrations.push(TeamAccess1796900000015);
export const migrationNames = migrations.map((migration) => migration.name);

export function createDataSource(env: NodeJS.ProcessEnv = process.env): DataSource {
  const rawUrl = env.DATABASE_URL?.trim();
  if (!rawUrl) throw new DatabaseConfigurationError('DATABASE_URL is missing.');

  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new DatabaseConfigurationError('DATABASE_URL is not a valid PostgreSQL URI.');
  }
  if (!['postgresql:', 'postgres:'].includes(url.protocol) || !url.hostname || !url.username || !url.password || url.pathname.length < 2) {
    throw new DatabaseConfigurationError('DATABASE_URL must include a host, database, user and password.');
  }

  // Use explicit verified TLS. URI options must not replace this pg SSL configuration.
  url.search = '';
  url.hash = '';
  let ca: string | undefined;
  const caFile = env.DB_SSL_CA_FILE?.trim();
  if (caFile) {
    try {
      ca = readFileSync(caFile, 'utf8');
    } catch {
      throw new DatabaseConfigurationError('DB_SSL_CA_FILE could not be read.');
    }
    if (!ca.includes('-----BEGIN CERTIFICATE-----')) {
      throw new DatabaseConfigurationError('DB_SSL_CA_FILE must contain a PEM certificate.');
    }
  }

  return new DataSource({
    type: 'postgres',
    url: url.toString(),
    schema: 'agripak',
    ssl: { rejectUnauthorized: true, ca },
    entities,
    migrations,
    migrationsTableName: 'schema_migrations',
    migrationsRun: false,
    synchronize: false,
    installExtensions: false,
    connectTimeoutMS: 5000,
    extra: { query_timeout: 15000 },
    poolSize: 4,
    logging: false,
  });
}

export function safeDatabaseError(error: unknown): string {
  if (error instanceof DatabaseConfigurationError) return error.message;
  if (typeof error === 'object' && error !== null && 'code' in error
    && typeof error.code === 'string' && /^[A-Z0-9_]{2,55}$/.test(error.code)) {
    const constraint = 'constraint' in error && typeof error.constraint === 'string'
      && /^[a-z][a-z0-9_]{0,62}$/.test(error.constraint) ? `, ${error.constraint}` : '';
    return `Database operation failed (${error.code}${constraint}).`;
  }
  return 'Database operation failed. Check the configuration and connection.';
}
