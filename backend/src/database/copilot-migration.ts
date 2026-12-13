import { readFile } from 'node:fs/promises';
import type { MigrationInterface, QueryRunner } from 'typeorm';
export class Copilot1796900000012 implements MigrationInterface {
  async up(runner:QueryRunner) { await runner.query(await readFile(new URL('../../database/0013-copilot.sql',import.meta.url),'utf8')); }
  async down() { throw new Error('Copilot migration is forward-only.'); }
}
