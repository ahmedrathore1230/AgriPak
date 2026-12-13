import {readFile} from 'node:fs/promises';
import type {MigrationInterface,QueryRunner} from 'typeorm';
export class CropIntelligence1796900000014 implements MigrationInterface {
  async up(runner:QueryRunner) { await runner.query(await readFile(new URL('../../database/0015-crop-intelligence.sql',import.meta.url),'utf8')); }
  async down() { throw new Error('Crop intelligence migration is forward-only.'); }
}
