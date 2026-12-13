import { readFile } from 'node:fs/promises';
import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AgriPakFoundation1796900000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    const sql = await readFile(new URL('../../database/0001-foundation.sql', import.meta.url), 'utf8');
    await runner.query(sql);
  }

  async down(): Promise<void> {
    throw new Error('This foundation migration cannot be rolled back automatically.');
  }
}
