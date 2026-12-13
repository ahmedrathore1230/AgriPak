import {readFile} from 'node:fs/promises';
import type {MigrationInterface,QueryRunner} from 'typeorm';

export class TeamAccess1796900000015 implements MigrationInterface {
  async up(runner:QueryRunner) {
    const ownerEmail=process.env.AGRIPAK_OWNER_EMAIL?.trim().toLowerCase();
    if(!ownerEmail) throw new Error('AGRIPAK_OWNER_EMAIL is required to apply the team migration.');
    await runner.query('LOCK TABLE agripak.farm_memberships IN SHARE ROW EXCLUSIVE MODE');
    const [owner]=await runner.query(`SELECT id FROM auth.users u WHERE lower(email)=$1 AND email_confirmed_at IS NOT NULL
      AND NOT is_anonymous AND (
        EXISTS (SELECT FROM agripak.farm_memberships WHERE user_id=u.id AND role='owner')
        OR NOT EXISTS (SELECT FROM agripak.farms)
      )
      AND NOT EXISTS (SELECT FROM agripak.farm_memberships WHERE role='owner' AND user_id<>u.id)`,[ownerEmail]);
    if(!owner||owner.id!==process.env.AGRIPAK_OWNER_ID?.trim()) throw new Error('Permanent owner verification failed. Team migration stopped.');
    await runner.query(await readFile(new URL('../../database/0016-team-access.sql',import.meta.url),'utf8'));
    await runner.query('INSERT INTO agripak.team_config(owner_id) VALUES ($1)',[owner.id]);
    await runner.query(`INSERT INTO agripak.team_accounts(user_id,email,registered_at,status)
      SELECT p.id,u.email,u.created_at,'approved' FROM agripak.user_profiles p JOIN auth.users u ON u.id=p.id
      WHERE p.id<>$1 AND u.email_confirmed_at IS NOT NULL AND u.email IS NOT NULL AND NOT u.is_anonymous
      AND EXISTS (SELECT FROM agripak.farm_memberships m WHERE m.user_id=p.id)`,[owner.id]);
  }
  async down() { throw new Error('Team access migration is forward-only.'); }
}
