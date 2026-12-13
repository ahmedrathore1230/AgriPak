import { readFile } from 'node:fs/promises';
import type { MigrationInterface, QueryRunner } from 'typeorm';

export class FieldSoil1796900000002 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    const sql = await readFile(new URL('../../database/0003-field-soil.sql', import.meta.url), 'utf8');
    await runner.query(sql);
  }

  async down(): Promise<void> {
    throw new Error('This migration cannot be rolled back automatically.');
  }
}
