import { readFile } from 'node:fs/promises';
import type { MigrationInterface, QueryRunner } from 'typeorm';
export class ProductionFinance1796900000010 implements MigrationInterface {
  async up(runner:QueryRunner) {
    await runner.query(await readFile(new URL('../../database/0011-production-finance.sql',import.meta.url),'utf8'));
  }
  async down() { throw new Error('Production and finance migration is forward-only.'); }
}
