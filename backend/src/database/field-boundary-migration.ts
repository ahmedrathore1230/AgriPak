import { readFile } from 'node:fs/promises';
import type { MigrationInterface, QueryRunner } from 'typeorm';

export class OptionalFieldBoundary1796900000001 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    const sql = await readFile(new URL('../../database/0002-optional-field-boundary.sql', import.meta.url), 'utf8');
    await runner.query(sql);
  }

  async down(): Promise<void> {
    throw new Error('This migration cannot be rolled back automatically.');
  }
}
