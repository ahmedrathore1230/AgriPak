import { readFile } from 'node:fs/promises';
import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ResourceIdentities1796900000008 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(await readFile(new URL('../../database/0009-resource-identities.sql', import.meta.url), 'utf8'));
  }

  async down() {
    throw new Error('Resource identity migration is forward-only.');
  }
}
