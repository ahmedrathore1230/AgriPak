
import { BadRequestException,ConflictException,HttpException,Injectable,NotFoundException,ServiceUnavailableException } from '@nestjs/common';
import type { Identity } from '../auth/identity.js';
import { ApplicationDatabase } from '../database/database.module.js';
import { FarmAccess } from '../farms/farm-access.js';
import type { EntityManager } from 'typeorm';
import { clean,intervention,pageLabels,refusal } from './copilot-policy.js';
import { GeminiProvider,providerError } from './gemini-provider.js';
import type { Turn } from './gemini-provider.js';
import { ReadTools,permitted } from './read-tools.js';
import { redactFarmNames,resolvePlan } from './grounding-plan.js';
import type { Grounding } from './grounding-model.js';
import {CropIntelligence} from './crop-intelligence.service.js';
import type {CropUpload} from './crop-images.js';

type Conversation={id:string;farmId:string|null;page:string;title:string;updatedAt:string};
type Message=Turn&{id:string;createdAt:string;grounding?:Grounding};
type Event={type:'delta';text:string}|{type:'done'}|{type:'error';message:string};
const columns='c.id,c.farm_id AS "farmId",c.page,c.title,c.updated_at AS "updatedAt"';
const accessible='c.owner_id=$1 AND (c.farm_id IS NULL OR EXISTS (SELECT FROM agripak.farm_memberships m WHERE m.user_id=$1 AND m.farm_id=c.farm_id))';
const messageCols='id,role,content,created_at AS "createdAt",grounding';

@Injectable()
export class CopilotService {
  private readonly active=new Set<string>();
  private readonly quota=new Map<string,{count:number;expires:number}>();
  constructor(private readonly database:ApplicationDatabase,private readonly farms:FarmAccess,private readonly provider:GeminiProvider,private readonly tools:ReadTools,
    private readonly cropIntelligence:CropIntelligence) {}

  private async verifyHistory(db:EntityManager,user:Identity,id:string) {
    const rows=await db.query(`SELECT grounding,strpos(content,'| Current valuation |')>0 AS "hasValuation"
      FROM agripak.ai_messages WHERE conversation_id=$1 AND grounding IS NOT NULL`,[id]);
    const roles=new Map<string,Awaited<ReturnType<FarmAccess['require']>>>();
    for(const {grounding,hasValuation} of rows) for(const farm of grounding.farmIds ?? []) {
      const role=roles.get(farm)??await this.farms.require(db,farm,user.id,'readFields');
      roles.set(farm,role);
      const legacyValuation=grounding.intent?.tool==='inventory'&&!grounding.ownerFarmIds&&hasValuation;
      if(!permitted(role,legacyValuation||grounding.ownerFarmIds?.includes(farm)?'owner':grounding.permission)) {
        throw new NotFoundException('Conversation report access unavailable.');
      }
      const fields=await this.farms.fieldScope(db,farm,user.id,role);
      if(fields&&(!grounding.fieldIds?.length||grounding.fieldIds.some((field:string)=>!fields.includes(field)))) {
        throw new NotFoundException('Conversation report access unavailable.');
      }
    }
  }

  list(user:Identity,search='') {
    return this.database.run(async db=>{
      const records=await db.query(`SELECT ${columns} FROM agripak.ai_conversations c WHERE ${accessible}
      AND ($2='' OR strpos(lower(c.title),lower($2))>0 OR EXISTS (
        SELECT FROM agripak.ai_messages m WHERE m.conversation_id=c.id AND strpos(lower(m.content),lower($2))>0))
      ORDER BY c.updated_at DESC,c.id LIMIT 80`,[user.id,search.trim()]);
      const allowed=[];
      for(const record of records) {
        try {await this.verifyHistory(db,user,record.id);allowed.push(record);}
        catch(error) {if(error instanceof HttpException)continue;throw error;}
      }
      return allowed;
    });
  }

  async check(db:EntityManager,user:Identity,id:string,lock=false):Promise<Conversation> {
    const [record]=await db.query(`SELECT ${columns} FROM agripak.ai_conversations c WHERE ${accessible} AND c.id=$2 ${lock?'FOR UPDATE':''}`,[user.id,id]);
    if(!record) throw new NotFoundException('Conversation unavailable.');
    if(record.farmId) await this.farms.require(db,record.farmId,user.id,'readFields');
    return record;
  }

  create(user:Identity,farmId?:string,page='ai') {
    return this.database.run(async db=>{
      if(farmId) await this.farms.require(db,farmId,user.id,'readFields');
      await db.query('INSERT INTO agripak.user_profiles(id,display_name) VALUES($1,$2) ON CONFLICT DO NOTHING',[user.id,user.initialName]);
      const [record]=await db.query(`INSERT INTO agripak.ai_conversations(owner_id,farm_id,page) VALUES($1,$2,$3)
        RETURNING id,farm_id AS "farmId",page,title,updated_at AS "updatedAt"`,[user.id,farmId??null,Object.hasOwn(pageLabels,page)?page:'ai']);
      return record;
    });
  }

  read(user:Identity,id:string) {
    return this.database.run(async db=>{
      const chat=await this.check(db,user,id);
      await this.verifyHistory(db,user,id);
      const messages=await db.query(`SELECT * FROM (SELECT ${messageCols},position FROM agripak.ai_messages
        WHERE conversation_id=$1 ORDER BY position DESC LIMIT 120) recent ORDER BY position`,[id]);
      return {...chat,messages:messages.map(({position:_,...message}:Message&{position:string})=>message)};
    });
  }

  rename(user:Identity,id:string,title:string) {
    return this.database.run(async db=>{
      await this.check(db,user,id,true);
      const name=clean(title).trim();
      if(!name) throw new BadRequestException('Enter a conversation title.');
      await db.query('UPDATE agripak.ai_conversations SET title=$2,updated_at=now() WHERE id=$1',[id,name.slice(0,100)]);
    });
  }

  remove(user:Identity,id:string) {
    return this.database.run(async db=>{
      await this.check(db,user,id,true);
      await db.query('DELETE FROM agripak.ai_conversations WHERE id=$1',[id]);
    });
  }

  private reserve(userId:string) {
    if(this.active.has(userId)) throw new ConflictException('Another response is already in progress.');
    if(this.active.size>=6) throw new HttpException('Copilot is busy. Try again shortly.',429);
    const now=Date.now();
    for(const [id,entry] of this.quota) if(entry.expires<=now) this.quota.delete(id);
    const entry=this.quota.get(userId)??{count:0,expires:now+60000};
    if(entry.count>=5) throw new HttpException('Wait a minute before sending another request.',429);
    entry.count++;this.quota.set(userId,entry);this.active.add(userId);
  }

  async answer(user:Identity,id:string,input:{text?:string;regenerate?:boolean;page?:string},client:AbortSignal,emit:(event:Event)=>void,images:CropUpload[]=[]) {
    await this.database.run(async db=>{await this.check(db,user,id);await this.verifyHistory(db,user,id);});
    this.reserve(user.id);
    const signal=AbortSignal.any([client,AbortSignal.timeout(35000)]);
    try {
      const {history,conversation,question,previous}=await this.database.run(async db=>{
        const conversation=await this.check(db,user,id,true);
        if(!input.regenerate) {
          const text=clean(input.text ?? '').trim() || (images.length?'Analyze the attached crop photos.':'');
          if(!text) throw new BadRequestException('Enter a question.');
          await db.query("INSERT INTO agripak.ai_messages(conversation_id,role,content) VALUES($1,'user',$2)",[id,text]);
          const heading=text.replace(/\s+/g,' ').slice(0,66);
          await db.query("UPDATE agripak.ai_conversations SET title=CASE WHEN title='New conversation' THEN $2 ELSE title END,updated_at=now() WHERE id=$1",[id,heading]);
        }
        const entries:Message[]=await db.query(`SELECT ${messageCols} FROM agripak.ai_messages WHERE conversation_id=$1 ORDER BY position DESC LIMIT 9`,[id]);
        const index=entries.findIndex(entry=>entry.role==='user');
        if(index<0) throw new BadRequestException('Send a question before regenerating.');
        const ordered=entries.slice(index).reverse();
        // Favor the newest context, and cap the overall transmitted history.
        let remaining=8500;
        const history:Turn[]=[];
        for(const entry of [...ordered].reverse()) {
          if(remaining<=0) break;
          const content=entry.grounding?'Previous authorized report topic: '+entry.grounding.intent.tool:clean(entry.content).slice(0,Math.min(remaining,2200));remaining-=content.length;
          history.unshift({role:entry.role,content});
        }
        while(history[0]?.role==='assistant') history.shift();
        return {conversation,question:entries[index],history,previous:entries.find(entry=>entry.grounding)?.grounding};
      });
      signal.throwIfAborted();
      const guessed=/[\u0600-\u06ff]/.test(question.content)?'ur':/\b(kya|kaise|mujhe|mera|hain|zaraat|fasal|batao)\b/i.test(question.content)?'roman':'en';
      const farms=await this.tools.farms(user);
      const safeHistory=history.map(turn=>({...turn,content:redactFarmNames(turn.content,farms)}));
      const scope=intervention.test(question.content)?{decision:'unsafe',language:guessed}:await this.provider.classify(safeHistory,signal);
      const intent='intent' in scope?scope.intent ?? {}:{};
      const plan=resolvePlan(question.content,images.length?{...intent,tool:'disease'}:intent,farms,conversation.farmId,previous);
      let grounding:Grounding|undefined;
      let response='';
      const fieldIds=plan.kind==='report'&&plan.farms[0]?.role==='supervisor'
        ? await this.database.run(db=>this.farms.fieldScope(db,plan.farms[0].id,user.id,'supervisor'))??undefined:undefined;
      function publish(text:string) {
        const safe=clean(text).slice(0,12000-response.length);
        if(safe){response+=safe;if(!grounding)emit({type:'delta',text:safe});}
      }
      if(scope.decision!=='allow') publish(refusal(scope.language,scope.decision==='unsafe'));
      else if(images.length&&(plan.kind==='report'||plan.kind==='general'||
        (plan.kind==='clarify'&&'missingFarm' in plan&&!conversation.farmId))) {
        if(plan.kind==='report'&&plan.farms.length!==1)throw new BadRequestException('Select one farm for a crop photo assessment.');
        const farm=plan.kind==='report'?plan.farms[0].id:conversation.farmId;
        const result=await this.cropIntelligence.diagnosis(user,farm,{...intent,symptoms:redactFarmNames(question.content,farms)},images,signal,false);
        const assessment=result.assessment;
        const sections:[string,string[]][]=[['Visible symptoms',assessment.symptoms],['Alternative explanations',assessment.alternatives],
          ['Environmental factors',assessment.environment],['Inspection and management',assessment.inspection],
          ['Prevention',assessment.prevention],['Uncertainty',assessment.limitations]];
        grounding={intent:{tool:'disease'},farmIds:farm?[farm]:[],permission:'read',fieldIds};
        publish('### Crop photo assessment\n'+assessment.status.replaceAll('_',' ')+' · '+assessment.severity.replaceAll('_',' ')+
          '\n\n**Likely crop:** '+assessment.crop+'\n\n**Possible condition:** '+assessment.condition+'\n\n'+
          sections.filter(([,items])=>items.length).map(([label,items])=>'**'+label+'**\n'+items.map(item=>'- '+item).join('\n')).join('\n\n')+
          (result.weather?'\n\n**Local weather model:** '+(result.weather.temperature??'Unavailable')+' °C, humidity '+(result.weather.humidity??'unavailable')+'%.':'')+
          (assessment.expert?'\n\nAn in-field agronomist assessment is recommended.':''));
      }
      else if(input.regenerate&&previous?.intent.tool==='disease') publish('Photos are not stored. Attach them again to repeat the assessment.');
      else if(plan.kind==='denied'||plan.kind==='clarify') publish(plan.text);
      else if(plan.kind==='report') {
        await this.provider.selectTool(plan.intent.tool,signal);
        const result=await this.tools.run(user,plan.farms,plan.intent,scope.language);
        signal.throwIfAborted();
        const ownerFarmIds=['yield','inventory'].includes(plan.intent.tool)?plan.farms.filter(farm=>farm.role==='owner').map(farm=>farm.id):undefined;
        const permission=plan.intent.tool==='yield'&&plan.farms[0].role==='accountant'?'finance':plan.permission;
        grounding={intent:plan.intent,farmIds:plan.farms.map(farm=>farm.id),permission,ownerFarmIds,fieldIds,chart:result.chart};
        publish(result.text);
      }
      else {
        const page=input.page && Object.hasOwn(pageLabels,input.page)?input.page:conversation.page;
        const stream=await this.provider.stream(safeHistory,(pageLabels[page]??pageLabels.ai)+(conversation.farmId?', farm context selected.':', general context.'),signal);
        let buffer='';
        for await(const chunk of stream) {
          signal.throwIfAborted();
          buffer+=(chunk.text ?? '');
          const boundary=buffer.lastIndexOf('\n');
          if(boundary>=0) {publish(buffer.slice(0,boundary+1));buffer=buffer.slice(boundary+1);}
          if(response.length+buffer.length>12000) break;
        }
        if(buffer) publish(buffer);
      }
      signal.throwIfAborted();
      if(!response.trim()) throw new ServiceUnavailableException('Gemini returned no usable text. Try again.');
      await this.database.run(async db=>{
        await this.check(db,user,id,true);
        signal.throwIfAborted();
        if(grounding) for(const farm of grounding.farmIds) {
          const role=await this.farms.require(db,farm,user.id,'readFields');
          if(!permitted(role,grounding.ownerFarmIds?.includes(farm)?'owner':grounding.permission))throw new NotFoundException('Report access unavailable.');
          const fields=await this.farms.fieldScope(db,farm,user.id,role);
          if(fields&&(!grounding.fieldIds?.length||grounding.fieldIds.some(field=>!fields.includes(field))))throw new NotFoundException('Report access unavailable.');
        }
        await db.query(`INSERT INTO agripak.ai_messages(conversation_id,role,content,reply_to,grounding) VALUES($1,'assistant',$2,$3,$4::jsonb)
          ON CONFLICT(conversation_id,reply_to) DO UPDATE SET content=excluded.content,grounding=excluded.grounding,updated_at=now()`,[id,response.trim(),question.id,grounding?JSON.stringify(grounding):null]);
        await db.query('UPDATE agripak.ai_conversations SET updated_at=now() WHERE id=$1',[id]);
      });
      // Grounded replies are sent only after current permissions are checked on save.
      if(grounding) emit({type:'delta',text:response});
      emit({type:'done'});
    } catch(error) {
      if(!client.aborted) throw providerError(error);
    } finally {this.active.delete(user.id);}
  }
}
