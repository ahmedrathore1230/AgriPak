import {BadRequestException,Body,ConflictException,Controller,Get,NotFoundException,Param,ParseUUIDPipe,Post,UseGuards} from '@nestjs/common';
import {ArrayMaxSize,ArrayUnique,IsArray,IsIn,IsOptional,IsString,IsUUID,MaxLength} from 'class-validator';
import {ApplicationDatabase} from '../database/database.module.js';
import {AuthGuard,CurrentUser} from './identity.js';
import type {Identity} from './identity.js';
import {TeamAccess} from './team-access.js';

const roles=['manager','accountant','supervisor'] as const;
class TeamDecision {
  @IsIn(['approve','reject','edit','suspend','restore']) action!:string;
  @IsOptional() @IsIn(roles) role?:typeof roles[number];
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(100) @IsUUID('all',{each:true}) farmIds?:string[];
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(500) @IsUUID('all',{each:true}) fieldIds?:string[];
  @IsOptional() @IsString() @MaxLength(500) note?:string;
}

@Controller('team')
@UseGuards(AuthGuard)
export class TeamController {
  constructor(private readonly db:ApplicationDatabase,private readonly access:TeamAccess) {}

  @Get()
  list(@CurrentUser() actor:Identity) {
    this.access.requireOwner(actor);
    return this.db.run(async db=>{
      const accounts=await db.query(`SELECT a.user_id AS id,p.display_name AS name,a.email,a.status,a.note,
        a.registered_at AS "registeredAt",true AS verified,
        coalesce((SELECT jsonb_agg(jsonb_build_object('farmId',m.farm_id,'role',m.role)) FROM agripak.farm_memberships m WHERE m.user_id=a.user_id),'[]') AS memberships,
        coalesce((SELECT jsonb_agg(field_id) FROM agripak.team_fields WHERE user_id=a.user_id),'[]') AS "fieldIds",
        coalesce((SELECT jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,'status',e.status,'attempts',e.attempts)) FROM agripak.team_mail e WHERE e.target=a.user_id),'[]') AS emails
        FROM agripak.team_accounts a JOIN agripak.user_profiles p ON p.id=a.user_id ORDER BY a.registered_at DESC`);
      const fields=await db.query(`SELECT f.id,f.name,f.farm_id AS "farmId" FROM agripak.fields f JOIN agripak.farm_memberships m
        ON m.farm_id=f.farm_id AND m.user_id=$1 AND m.role='owner' ORDER BY f.name`,[actor.id]);
      const audit=await db.query('SELECT id,target,action,actor,previous,updated,occurred_at AS "at" FROM agripak.team_audit ORDER BY occurred_at DESC LIMIT 100');
      return {accounts,fields,audit};
    });
  }

  @Post(':id/decision')
  decide(@CurrentUser() actor:Identity,@Param('id',ParseUUIDPipe) id:string,@Body() input:TeamDecision) {
    this.access.requireOwner(actor);
    if(id===actor.id)throw new ConflictException('The permanent owner cannot be changed.');
    return this.db.run(async db=>{
      const [account]=await db.query('SELECT status,note FROM agripak.team_accounts WHERE user_id=$1 FOR UPDATE',[id]);
      if(!account)throw new NotFoundException('Team account unavailable.');
      const snapshot=async()=>({
        ...(await db.query('SELECT status,note FROM agripak.team_accounts WHERE user_id=$1',[id]))[0],
        memberships:await db.query('SELECT farm_id,role FROM agripak.farm_memberships WHERE user_id=$1 ORDER BY farm_id',[id]),
        fields:await db.query('SELECT farm_id,field_id FROM agripak.team_fields WHERE user_id=$1 ORDER BY farm_id,field_id',[id]),
      });
      const previous=await snapshot();
      const {action,role,farmIds=[],fieldIds=[]}=input;
      const allowed:Record<string,string[]>={approve:['pending','rejected'],reject:['pending'],edit:['approved','suspended'],suspend:['approved'],restore:['suspended']};
      if(!allowed[action].includes(account.status))throw new ConflictException('This decision is unavailable for the current account status.');
      if(action==='approve'||action==='edit') {
        if(!role||action==='approve'&&!farmIds.length||role!=='supervisor'&&fieldIds.length) {
          throw new BadRequestException('Select a role and valid farm or field access.');
        }
        const farms=await db.query("SELECT farm_id FROM agripak.farm_memberships WHERE user_id=$1 AND role='owner' AND farm_id=ANY($2::uuid[]) FOR SHARE",[actor.id,farmIds]);
        const fields=await db.query('SELECT id,farm_id FROM agripak.fields WHERE id=ANY($1::uuid[]) AND farm_id=ANY($2::uuid[]) FOR SHARE',[fieldIds,farmIds]);
        if(farms.length!==farmIds.length||fields.length!==fieldIds.length||
          role==='supervisor'&&farmIds.some(farm=>!fields.some((field:{farm_id:string})=>field.farm_id===farm))) {
          throw new BadRequestException('Select owned farms and at least one assigned field for each supervisor farm.');
        }
        await db.query('DELETE FROM agripak.team_fields WHERE user_id=$1',[id]);
        await db.query("DELETE FROM agripak.farm_memberships WHERE user_id=$1 AND role<>'owner' AND NOT(farm_id=ANY($2::uuid[]))",[id,farmIds]);
        for(const farm of farmIds)await db.query(`INSERT INTO agripak.farm_memberships(farm_id,user_id,role) VALUES($1,$2,$3)
          ON CONFLICT(farm_id,user_id) DO UPDATE SET role=excluded.role WHERE agripak.farm_memberships.role<>'owner'`,[farm,id,role]);
        for(const field of fields)await db.query('INSERT INTO agripak.team_fields(user_id,farm_id,field_id) VALUES($1,$2,$3)',[id,field.farm_id,field.id]);
      }
      const status=({approve:'approved',reject:'rejected',suspend:'suspended',restore:'approved'} as Record<string,string>)[action]??account.status;
      await db.query('UPDATE agripak.team_accounts SET status=$2,note=coalesce($3,note) WHERE user_id=$1',[id,status,input.note?.trim()??null]);
      if(['approve','reject'].includes(action)) {
        await db.query("UPDATE agripak.team_mail SET status='failed',attempts=3 WHERE target=$1 AND kind='pending' AND status='queued'",[id]);
        await db.query('INSERT INTO agripak.team_mail(target,kind,payload) VALUES($1,$2,$3)',[id,status,JSON.stringify({role})]);
      }
      await db.query('INSERT INTO agripak.team_audit(actor,target,action,previous,updated) VALUES($1,$2,$3,$4,$5)',
        [actor.id,id,action,JSON.stringify(previous),JSON.stringify(await snapshot())]);
      return {status};
    });
  }

  @Post('email/:id/resend')
  resend(@CurrentUser() actor:Identity,@Param('id',ParseUUIDPipe) id:string) {
    this.access.requireOwner(actor);
    return this.db.run(async db=>{
      const rows=await db.query(`UPDATE agripak.team_mail e SET status='queued',attempts=0,next_at=now()
        FROM agripak.team_accounts a WHERE e.id=$1 AND e.target=a.user_id AND e.status='failed'
        AND e.kind=a.status RETURNING e.target`,[id]);
      if(!rows.length)throw new ConflictException('This email is no longer eligible for resend.');
      await db.query("INSERT INTO agripak.team_audit(actor,target,action,previous,updated) VALUES($1,$2,'resend','{}','{}')",[actor.id,rows[0].target]);
      return {status:'queued'};
    });
  }
}
