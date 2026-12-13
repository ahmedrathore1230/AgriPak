import { readFile } from 'node:fs/promises';
import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ResourceDetails1796900000007 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(await readFile(new URL('../../database/0008-resource-details.sql', import.meta.url), 'utf8'));
  }

  async down() {
    throw new Error('Resource details migration is forward-only.');
  }
}
