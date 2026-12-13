import {ForbiddenException,Injectable,ServiceUnavailableException} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {ApplicationDatabase} from '../database/database.module.js';
import type {Identity} from './identity.js';

@Injectable()
export class TeamAccess {
  constructor(private readonly db:ApplicationDatabase,private readonly config:ConfigService) {}
  async account(user:Identity) {
    const configuredOwner=this.config.get<string>('AGRIPAK_OWNER_ID')?.trim();
    return this.db.run(async db=>{
      if(!configuredOwner) {
        const [state]=await db.query("SELECT to_regclass('agripak.team_config') IS NOT NULL AS enabled");
        if(state.enabled)throw new ServiceUnavailableException('Team access configuration unavailable.');
        return null;
      }
      const [binding]=await db.query('SELECT owner_id FROM agripak.team_config');
      if(binding?.owner_id!==configuredOwner) {
        throw new ServiceUnavailableException('Team access configuration unavailable.');
      }
      if(binding.owner_id===user.id)return {status:'approved',owner:true,signInRequired:false};
      const [account]=await db.query(`SELECT status,(SELECT extract(epoch FROM max(occurred_at))::float8 FROM agripak.team_audit
        WHERE target=$1 AND action='approve') AS "approvedAt" FROM agripak.team_accounts WHERE user_id=$1`,[user.id]);
      if(!account) {
        await db.query('INSERT INTO agripak.user_profiles(id,display_name) VALUES($1,$2) ON CONFLICT DO NOTHING',[user.id,user.initialName]);
        await db.query(`WITH added AS (
          INSERT INTO agripak.team_accounts(user_id,email,registered_at,status)
          SELECT id,email,created_at,'pending' FROM auth.users WHERE id=$1 AND email_confirmed_at IS NOT NULL AND NOT is_anonymous
          ON CONFLICT DO NOTHING RETURNING user_id)
          INSERT INTO agripak.team_mail(target,kind) SELECT user_id,'pending' FROM added ON CONFLICT DO NOTHING`,[user.id]);
      }
      const signInRequired=account?.status==='approved'&&account.approvedAt!=null&&(user.passwordSignInAt??0)<account.approvedAt;
      return {status:(account?.status??'pending') as string,owner:false,signInRequired};
    });
  }

  requireOwner(user:Identity) {
    if(!user.owner)throw new ForbiddenException('Owner access required.');
  }
}
