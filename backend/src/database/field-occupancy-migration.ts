import { readFile } from 'node:fs/promises';
import type { MigrationInterface, QueryRunner } from 'typeorm';

export class FieldOccupancy1796900000003 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(await readFile(new URL('../../database/0004-field-occupancy.sql', import.meta.url), 'utf8'));
  }

  async down(): Promise<void> {
    throw new Error('This migration cannot be rolled back automatically.');
  }
}
