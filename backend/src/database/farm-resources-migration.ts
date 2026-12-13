import { readFile } from 'node:fs/promises';
import type { MigrationInterface, QueryRunner } from 'typeorm';

export class FarmResources1796900000006 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(await readFile(new URL('../../database/0007-farm-resources.sql', import.meta.url), 'utf8'));
  }
  async down(): Promise<void> {
    throw new Error('This migration cannot be rolled back automatically.');
  }
}
