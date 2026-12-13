import {Injectable} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {ApplicationDatabase} from '../database/database.module.js';

@Injectable()
export class TeamMail {
  private timer?:ReturnType<typeof setInterval>;
  private working=false;
  constructor(private readonly db:ApplicationDatabase,private readonly config:ConfigService) {}

  onModuleInit() {
    const ownerEmail=this.config.get<string>('AGRIPAK_OWNER_EMAIL')?.trim();
    if(!ownerEmail||!['AGRIPAK_OWNER_ID','RESEND_API_KEY','TEAM_EMAIL_FROM','TEAM_APP_URL'].every(key=>this.config.get(key)))return;
    this.timer=setInterval(()=>void this.deliver(ownerEmail),15000);
    this.timer.unref();
  }
  onModuleDestroy(){clearInterval(this.timer);}

  private async deliver(ownerEmail:string) {
    if(this.working)return;
    this.working=true;
    try {
      await this.db.run(db=>db.query("UPDATE agripak.team_mail SET status='failed' WHERE status='sending' AND attempts>=3 AND next_at<=now()"));
      const [mail]=await this.db.run(db=>db.query(`WITH candidate AS (
          SELECT e.id FROM agripak.team_mail e JOIN agripak.team_accounts a ON a.user_id=e.target
          WHERE e.status IN ('queued','sending') AND e.next_at<=now() AND e.attempts<3 AND e.kind=a.status
          ORDER BY e.next_at FOR UPDATE OF e SKIP LOCKED LIMIT 1
        ) UPDATE agripak.team_mail e SET status='sending',attempts=e.attempts+1,next_at=now()+interval '1 minute'
        FROM candidate c,agripak.team_accounts a,agripak.user_profiles p WHERE e.id=c.id AND a.user_id=e.target AND p.id=e.target
        RETURNING e.id,e.kind,e.payload,e.attempts,a.email,a.registered_at,p.display_name`));
      if(!mail)return;
      let providerId:string|undefined;
      try {
        const pending=mail.kind==='pending',approved=mail.kind==='approved';
        const link=new URL(pending?'/dashboard/team':'/login',this.config.getOrThrow<string>('TEAM_APP_URL')).toString();
        const role=({manager:'Farm Manager',accountant:'Accountant',supervisor:'Field Supervisor'} as Record<string,string>)[mail.payload.role];
        const subject=pending?'AgriPak registration awaiting approval':approved?'Your AgriPak access is approved':'AgriPak registration decision';
        const body=pending?`${mail.display_name} (${mail.email}) registered at ${new Date(mail.registered_at).toISOString()}. Status: Pending Approval. Review: ${link}`
          :approved?`Your AgriPak role is ${role}. Sign in to see your assigned farms and fields: ${link}`:'Your request for AgriPak access was rejected. Contact your AgriPak administrator for details.';
        const result=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
          headers:{Authorization:'Bearer '+this.config.get('RESEND_API_KEY'),'Content-Type':'application/json','Idempotency-Key':mail.id},
          body:JSON.stringify({from:this.config.get('TEAM_EMAIL_FROM'),to:[pending?ownerEmail:mail.email],subject,text:body})});
        if(result.ok)providerId=(await result.json()).id;
      } catch { /* The outbox retains failures for bounded retry and owner review. */ }
      await this.db.run(db=>db.query(`UPDATE agripak.team_mail SET status=$2,provider_id=$3,next_at=now()+make_interval(mins=>attempts*2)
        WHERE id=$1 AND attempts=$4`,[mail.id,providerId?'sent':mail.attempts>=3?'failed':'queued',providerId??null,mail.attempts]));
    } catch { /* A later tick can reclaim a timed-out delivery. */ }
    finally {this.working=false;}
  }
}
