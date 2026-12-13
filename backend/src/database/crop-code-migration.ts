import { readFile } from 'node:fs/promises';
import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CropCodes1796900000005 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(await readFile(new URL('../../database/0006-crop-codes.sql', import.meta.url), 'utf8'));
  }
  async down(): Promise<void> {
    throw new Error('This migration cannot be rolled back automatically.');
  }
}
