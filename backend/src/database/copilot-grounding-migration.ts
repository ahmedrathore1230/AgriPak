import { readFile } from 'node:fs/promises';
import type { MigrationInterface,QueryRunner } from 'typeorm';
export class CopilotGrounding1796900000013 implements MigrationInterface {
  async up(runner:QueryRunner) { await runner.query(await readFile(new URL('../../database/0014-copilot-grounding.sql',import.meta.url),'utf8')); }
  async down() { throw new Error('Copilot grounding migration is forward-only.'); }
}
