import { readFile } from 'node:fs/promises';
import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ResourceRequests1796900000009 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(await readFile(new URL('../../database/0010-resource-requests.sql', import.meta.url), 'utf8'));
  }
  async down() {
    throw new Error('Resource requests migration is forward-only.');
  }
}
