import { readFile } from 'node:fs/promises';
import type { MigrationInterface, QueryRunner } from 'typeorm';
export class WeatherIntelligence1796900000011 implements MigrationInterface {
  async up(runner:QueryRunner) {
    await runner.query(await readFile(new URL('../../database/0012-weather.sql',import.meta.url),'utf8'));
  }
  async down() { throw new Error('Weather migration is forward-only.'); }
}
