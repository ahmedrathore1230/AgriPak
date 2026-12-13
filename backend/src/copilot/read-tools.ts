
import { Injectable } from '@nestjs/common';
import { ApplicationDatabase } from '../database/database.module.js';
import { FarmAccess } from '../farms/farm-access.js';
import type { Identity } from '../auth/identity.js';
import { PlanningService } from '../farms/planning.service.js';
import { RequestsService } from '../farms/requests.service.js';
import { ResourceKind } from '../farms/resource.dto.js';
import { ResourcesService } from '../farms/resources.service.js';
import { ProductionFinanceService } from '../farms/production-finance.service.js';
import { WeatherService } from '../farms/weather.service.js';
import { financial,normalize } from './grounding-model.js';
import type { Chart,Farm,Grounding,Intent,Tool } from './grounding-model.js';
import {businessReport,makeBaseline,scenarioReport} from './business-analysis.js';
import type {HarvestRecord,OperatingEntry} from './business-analysis.js';
import {pkr,rounded} from './scenario.js';
import {CropIntelligence} from './crop-intelligence.service.js';
import {clean} from './copilot-policy.js';

type Cell=string|number|null|undefined;
export type Table={title:string;columns:string[];rows:Cell[][];points?:Chart['points'];unit?:string;footnote?:string;comparison?:number};
type Ledger={id:string;direction:string;category:string;amount:number|null;date:string;bucket:string;payment:string};
type LoanPayment={date:string;principal:number;interest:number};
type LoanBalance={code:string;outstanding:number;overdue:number;installments:{payments:LoanPayment[]}[]|null};
const money=(v:number)=>'PKR '+v.toLocaleString('en-PK',{maximumFractionDigits:2,minimumFractionDigits:2});
const total=<T,>(items:T[],value:(item:T)=>number|null|undefined)=>items.reduce((sum,item)=>sum+(value(item) ?? 0),0);
const num=(v:number,digits=2)=>Number(v.toFixed(digits));
const cut=(v:unknown)=>typeof v==='string'?v.slice(0,100):'';
const cell=(v:Cell)=>clean(String(v ?? '—')).replace(/[|\r\n]/g,' ').replace(/[<>]/g,'').slice(0,160);
const date=(v:unknown)=>v?new Date(String(v)).toISOString().slice(0,10):'';
const localDay=(v:unknown)=>v?new Date(+new Date(String(v))+5*3600000).toISOString().slice(0,10):'';
const range=(day:string,i:Intent)=>(!i.from||day>=i.from)&&(!i.to||day<=i.to);
const overlap=(start:unknown,end:unknown,i:Intent)=>!i.from&&!i.to || (!!start&&!!end&&(!i.from||localDay(end)>=i.from)&&(!i.to||localDay(start)<=i.to));
const safeMatch=(candidate:string,expected?:string)=>!expected||normalize(candidate).includes(normalize(expected));
const status=(value:string)=>value?.replaceAll('_',' ') ?? '—';
const active=(value:string)=>value==='planned'||value==='in_progress';

export function toolPermission(tool:Tool):Grounding['permission'] {
  if(financial.has(tool))return 'finance';
  if(['workforce','inventory','equipment'].includes(tool))return 'operations';
  if(['activities','requests'].includes(tool))return 'tasks';
  return 'read';
}
export function permitted(role:string,permission:Grounding['permission']) {
  return permission==='read'||role==='owner'||permission==='finance'&&role==='accountant'||
    permission==='tasks'&&['worker','manager'].includes(role)||permission==='operations'&&role==='manager';
}

@Injectable()
export class ReadTools {
  constructor(private readonly db:ApplicationDatabase,private readonly planning:PlanningService,private readonly resources:ResourcesService,
    private readonly requests:RequestsService,private readonly finances:ProductionFinanceService,private readonly weather:WeatherService,
    private readonly access:FarmAccess,private readonly cropIntelligence:CropIntelligence) {}

  farms(user:Identity):Promise<Farm[]> {
    return this.db.run(db=>db.query(`SELECT f.id,f.name,m.role FROM agripak.farms f JOIN agripak.farm_memberships m ON m.farm_id=f.id
      WHERE m.user_id=$1 ORDER BY f.name,f.id`,[user.id]));
  }

  async run(user:Identity,farms:Farm[],intent:Intent & {tool:Tool},language:string) {
    const outputs=await Promise.all(farms.map(farm=>this.lookup(user,farm,intent,language)));
    const formats:Record<string,{source:string;noRows:string;top:string;across:string}>={
      en:{source:'AgriPak source',noRows:'No matching stored records for this scope.',top:'Highest operating profit',across:'Total across the selected farms'},
      ur:{source:'AgriPak کے ریکارڈ',noRows:'اس انتخاب کے لیے کوئی ریکارڈ نہیں ملا۔',top:'سب سے زیادہ آپریٹنگ منافع',across:'منتخب فارموں کا مجموعہ'},
      roman:{source:'AgriPak ke records',noRows:'Is intikhab ke liye koi record nahi mila.',top:'Sab se zyada operating munafa',across:'Muntakhib farms ka kul'},
    };
    const labels=formats[language]??formats.en;
    const dates=intent.from||intent.to?' · '+(intent.from??'earliest')+' to '+(intent.to??'latest'):'';
    let body=outputs.map((output,index)=>{
      const table=output.rows.length?['| '+output.columns.map(cell).join(' | ')+' |',
        '| '+output.columns.map(()=>'---').join(' | ')+' |',...output.rows.slice(0,18).map(row=>'| '+row.map(cell).join(' | ')+' |')].join('\n'):labels.noRows;
      return '### '+cell(farms[index].name)+' · '+output.title+'\n'+table+(output.footnote?'\n\n'+output.footnote:'')+
        (output.rows.length>18?'\n\nShowing 18 of '+output.rows.length+' matching entries.':'');
    }).join('\n\n');
    if(intent.tool==='farm')body='**Farms in this report:** '+farms.length+'\n\n'+body;
    const points=intent.tool==='finance' && farms.length>1 ? outputs.flatMap((output,index)=>
      output.points?.some(point=>point.name==='Total')?[{name:farms[index].name,value:output.points.find(point=>point.name==='Total')!.value}]:[])
      :intent.tool==='loans'&&farms.length>1?outputs.flatMap((output,index)=>output.points?[{name:farms[index].name,value:total(output.points,item=>item.value)}]:[])
      :outputs.length===1?(outputs[0].points??[]).filter(point=>point.name!=='Total')
      :intent.tool==='scenario'?outputs.flatMap((output,index)=>(output.points??[]).map(point=>({name:farms[index].name+' · '+point.name,value:point.value})))
      :intent.tool==='business'?outputs.flatMap((output,index)=>output.comparison===undefined?[]:[{name:farms[index].name,value:output.comparison}]):[];
    if(intent.tool==='business'&&farms.length>1&&points.length) {
      const ordered=[...points].sort((a,b)=>b.value-a.value);
      body+='\n\n**Recorded operating profit comparison**\n'+ordered.map(point=>'- '+cell(point.name)+' · '+money(point.value)).join('\n');
    }
    if(farms.length>1&&points.length===farms.length&&(intent.tool==='finance'||intent.tool==='loans')) {
      body+='\n\n**'+labels.across+':** '+money(total(points,item=>item.value));
      if(intent.metric==='profit') {
        const highest=Math.max(...points.map(item=>item.value));
        body+='\n\n**'+labels.top+':** '+points.filter(item=>item.value===highest).map(item=>cell(item.name)).join(', ')+' · '+money(highest);
      }
    }
    const type=intent.chart==='pie'&&(points.some(point=>point.value<0)||intent.tool==='scenario')?'bar':intent.chart==='line'&&farms.length>1?'bar':intent.chart;
    const chart:Chart|undefined=type&&points.length?{type,title:cell(intent.tool==='business'&&farms.length>1?'Recorded operating profit':outputs[0].title),unit:outputs[0].unit??'',
      points:points.slice(0,18).map(point=>({name:cell(point.name),value:point.value})).filter(point=>Number.isFinite(point.value))}:undefined;
    return {text:body+'\n\n'+labels.source+': '+(intent.tool==='weather'?'Open-Meteo via AgriPak':'authorized saved records')+dates+'.',chart};
  }

  private async fields(user:Identity,farm:Farm) {
    // Field names and area are the same saved values shown by Field Management.
    return this.db.run(async db=>{
      const role=await this.access.require(db,farm.id,user.id,'readFields');
      const scope=await this.access.fieldScope(db,farm.id,user.id,role);
      return db.query(`SELECT f.id,f.name,f.area_ha::float8 AS hectares,f.boundary_geojson IS NOT NULL AS mapped
      FROM agripak.fields f JOIN agripak.farm_memberships m ON m.farm_id=f.farm_id
      WHERE f.farm_id=$1 AND m.user_id=$2 AND ($3::uuid[] IS NULL OR f.id=ANY($3)) ORDER BY f.name,f.id`,[farm.id,user.id,scope]);
    }) as Promise<{id:string;name:string;hectares:number;mapped:boolean}[]>;
  }

  private async lookup(user:Identity,farm:Farm,i:Intent&{tool:Tool},language:string):Promise<Table> {
    const id=farm.id;
    const fields= i.field||i.tool==='farm'||i.tool==='fields'?await this.fields(user,farm):[];
    const matches=i.field?fields.filter(field=>safeMatch(field.name,i.field)):[];
    if(i.field&&matches.length!==1) return {title:'Field selection',columns:['Field'],rows:[],footnote:matches.length?'Several fields match. Please specify the full field name.':'That field is unavailable in this farm.'};
    const field=matches[0]?.id;
    const filter={from:i.from,to:i.to,fieldId:field};
    if(i.crop&&['finance','sales','budgets','loans'].includes(i.tool)&&i.tool!=='sales') {
      return {title:'Crop filter',columns:[],rows:[],footnote:'This financial report supports farm, field and date filters. Please specify a field for a crop-specific financial question.'};
    }
    switch(i.tool) {
      case 'disease':
        return {title:'Crop photo assessment',columns:[],rows:[],footnote:'Attach one to three crop photos, or open Disease Analysis to save an assessment for a field.'};
      case 'yield': {
        const report=await this.cropIntelligence.predict(user,id,{...i.yieldInputs,from:i.from,to:i.to,crop:i.crop,field:i.field},false);
        if(report.status==='insufficient')return {title:'Yield estimation',columns:[],rows:[],footnote:report.message};
        const scenarios=[report.baseline,...report.range,...(report.alternative?[report.alternative]:[])];
        const title=language==='ur'?'متوقع پیداوار':language==='roman'?'Mutawaqqa paidawar':'Projected yield';
        return {title:title+' · '+report.cycle.cropName,columns:['Scenario','Net production kg','Yield kg/acre','Potential gross PKR'],
          rows:scenarios.map(row=>[row.label,row.productionKg,row.yieldKgPerAcre,row.grossRevenue==null?'Price unavailable':pkr(row.grossRevenue)]),
          points:scenarios.map(row=>({name:row.label,value:row.productionKg})),unit:'kg',
          footnote:[report.method,report.sampleCount+' comparable cycles. '+report.priceSource+'.',...report.risks,...report.assumptions,...report.recommendations].join(' ')};
      }
      case 'business':
      case 'scenario':
        return this.business(user,farm,i,filter,language);
      case 'farm':
      case 'fields': {
        const list=field?matches:fields;
        const plan=await this.planning.summary(user,id);
        return {title:i.tool==='farm'?'Farm and land summary':'Field acreage',columns:['Field','Hectares','Acres','Mapped','Active crops'],
          rows:list.map(item=>[item.name,item.hectares,num(item.hectares*2.4710538147),item.mapped?'Yes':'No',
            plan.activeCrops.filter((crop:{fieldId:string})=>crop.fieldId===item.id).map((crop:{cropName:string})=>crop.cropName).join(', ')||'—']),
          footnote:list.length?'Saved acreage: '+num(total(list,item=>item.hectares)*2.4710538147)+' ac. Coverage reflects saved field records.':undefined,
          points:list.map(item=>({name:item.name,value:num(item.hectares*2.4710538147)})),unit:'acres'};
      }
      case 'crops': {
        const plan=await this.planning.crops(user,id);
        return {title:'Crop cycles and seasons',columns:['Crop','Field','Season','Planted','Expected harvest','Stage'],
          rows:plan.cycles.filter((item:any)=>(!field||item.fieldId===field)&&safeMatch(item.cropName,i.crop)&&
            (!i.from||item.endsOn>=i.from)&&(!i.to||item.startsOn<=i.to)).map((item:any)=>
            [item.cropName,item.fieldName,item.seasonName,item.startsOn,item.endsOn,status(item.stage)]),
          footnote:plan.seasons.length?'Growing seasons: '+plan.seasons.slice(0,12).map((season:any)=>cell(season.name)+' ('+season.startsOn+' to '+season.endsOn+')').join(', '):undefined};
      }
      case 'activities': {
        const list=await this.planning.schedule(user,id);
        return {title:'Scheduled farm activities',columns:['Activity','Field','Date (PKT)','Status'],
          rows:list.filter((item:any)=>(!field||item.fieldId===field)&&overlap(item.startsAt,item.endsAt,i)).map((item:any)=>[item.kind,item.fieldName,localDay(item.startsAt),status(item.status)])};
      }
      case 'requests': {
        const list=await this.requests.list(user,id);
        return {title:'Resource requests and fulfillment',columns:['Request','Required','Status','Items fulfilled'],
          rows:list.filter((item:any)=>(!field||item.fieldId===field)&&overlap(item.startsAt,item.endsAt,i)).map((item:any)=>
            [item.code+' · '+item.title,localDay(item.startsAt),status(item.status),item.items.filter((line:any)=>line.fulfilled===line.quantity).length+'/'+item.items.length])};
      }
      case 'equipment': {
        const records=await this.resources.list(user,id,ResourceKind.Equipment);
        const timeFilter=i.from||i.to?i:{from:new Date(Date.now()+5*3600000).toISOString().slice(0,10)};
        const selected=records.records.filter((r:any)=>safeMatch(r.name+' '+r.machineryType+' '+r.code,i.equipment));
        return {title:'Equipment and allocations',columns:['Equipment','Code','Availability','Overlapping allocations'],
          rows:selected.map((r:any)=>{
            const bookings=(records.bookings??[]).filter((item:any)=>item.resourceId===r.id&&active(item.status)&&overlap(item.startsAt,item.endsAt,timeFilter));
            const inService=r.maintenance==='in_service';
            return [r.name,r.code,!r.active||inService?'Unavailable':bookings.length?'Booked in period':'Available',
              bookings.map((item:any)=>item.fieldName+' ('+localDay(item.startsAt)+')').join(', ')||'—'];
          }),footnote:'Availability is checked for the whole reporting period. The existing scheduler validates specific slots.'};
      }
      case 'workforce': {
        const records=await this.resources.list(user,id,ResourceKind.Workforce);
        const groups=new Map<string,{staff:number;available:number;assignments:number}>();
        for(const record of records.records) {
          const key=record.specialization||'Unspecified';
          const group=groups.get(key)??{staff:0,available:0,assignments:0};
          group.staff++;if(record.active)group.available++;
          group.assignments+=(records.bookings??[]).filter((b:any)=>b.resourceId===record.id&&(!field||b.fieldId===field)&&overlap(b.startsAt,b.endsAt,i)).length;
          groups.set(key,group);
        }
        return {title:'Workforce summary',columns:['Specialization','Workers','Available','Assignments'],
          rows:[...groups].map(([key,value])=>[key,value.staff,value.available,value.assignments])};
      }
      case 'inventory': {
        const records=await this.resources.list(user,id,ResourceKind.Inventory);
        return {title:'Inventory and shortages',columns:['Item','On hand','Minimum','Stock status',...(farm.role==='owner'?['Current valuation']:[])],
          rows:[...records.records].sort((a,b)=>Number(b.stock<=b.minimumStock)-Number(a.stock<=a.minimumStock)).map(r=>[
            r.name,r.stock+' '+r.unit,r.minimumStock+' '+r.unit,r.stock<=r.minimumStock?'Low stock':'Above minimum',
            ...(farm.role==='owner'?[money(r.valuation)]:[])]),
          footnote:'Balances are current. Valuation uses the inventory ledger. An unpriced receipt does not establish a market price.'};
      }
      case 'harvest': {
        const records=await this.finances.harvests(user,id);
        const list=records.filter((item:any)=>(!field||item.fieldId===field)&&safeMatch(item.crop,i.crop)&&range(item.date,i));
        return {title:'Harvest production',columns:['Harvest','Crop','Field','Date','Net kg','Net kg/acre'],
          rows:list.map((item:any)=>[item.code,item.crop,item.field,item.date,num(item.kg-item.lossKg),num(item.yield)]),
          points:list.map((item:any)=>({name:item.code,value:num(item.kg-item.lossKg)})),unit:'kg'};
      }
      case 'sales': {
        const harvest=await this.finances.harvests(user,id);
        const list=harvest.filter((item:any)=>(!field||item.fieldId===field)&&safeMatch(item.crop,i.crop))
          .flatMap((item:any)=>(item.sales??[]).filter((sale:any)=>range(sale.date,i)).map((sale:any)=>({...sale,crop:item.crop,field:item.field})));
        const demo=await this.isDemo(id);
        return {title:'Crop sales',columns:['Date','Crop','Field','Quantity kg','Recorded revenue','Payment'],
          rows:list.map((sale:any)=>[sale.date,sale.crop,sale.field,sale.kg,money(sale.amount),sale.payment]),
          footnote:(list.length?'Recorded sales revenue: '+money(total(list,(sale:any)=>sale.amount))+'. ':'')+demo,
          points:list.map((sale:any)=>({name:sale.date+' '+sale.crop,value:sale.amount})),unit:'PKR'};
      }
      case 'finance': return this.finance(user,farm,i,filter);
      case 'budgets': {
        const snapshot=await this.finances.snapshot(user,id,filter);
        return {title:'Budgets and disbursements',columns:['Purpose','Status','Requested','Approved','Disbursed','Utilized','Remaining'],
          rows:snapshot.budgets.map((item:any)=>[item.purpose,item.status,money(item.amount),money(item.approved),money(item.disbursed),money(item.utilized),money(item.remaining)]),
          footnote:'Budget and disbursement balances are current. '+await this.isDemo(id)};
      }
      case 'loans': {
        const loans:LoanBalance[]=await this.finances.loans(user,id);
        const scheduled=loans.filter(loan=>loan.installments?.length);
        return {title:'Loan balances and repayment history',columns:['Loan','Outstanding principal','Overdue','Recorded repayments in period'],
          rows:loans.map(loan=>loan.installments?.length?[loan.code,money(loan.outstanding),money(loan.overdue),money(total(
            loan.installments.flatMap(line=>line.payments??[]).filter(payment=>range(payment.date,i)),payment=>payment.principal+payment.interest))]:
            [loan.code,'Unavailable','Unavailable','Unavailable']),
          points:scheduled.map(loan=>({name:loan.code,value:loan.outstanding})),unit:'PKR',
          footnote:(scheduled.length?'Total outstanding principal: '+money(total(scheduled,loan=>loan.outstanding))+'. ':'')+
            (scheduled.length<loans.length?'Totals exclude loans without saved installment records. ':'')+await this.isDemo(id)};
      }
      case 'weather': {
        const result=await this.weather.load(user,id,field,false,false);
        if(!result.weather)return {title:'Weather',columns:['Field'],rows:[],footnote:'A saved field boundary is needed to find weather.'};
        const forecast=result.weather;
        const days=forecast.daily.filter(day=>range(day.time,i));
        const location=result.location?.locality??result.site.fieldName??farm.name;
        const alerts=result.alerts.map(alert=>cut(alert.title)).slice(0,5);
        return {title:'Weather · '+cell(location),columns:i.from||i.to?['Date','Low °C','High °C','Rain probability %']:['Local time','Temperature °C','Humidity %','Wind km/h'],
          rows:i.from||i.to?days.map(day=>[day.time,day.temperature_2m_min,day.temperature_2m_max,day.precipitation_probability_max]):
            [[forecast.current.time,forecast.current.temperature_2m,forecast.current.relative_humidity_2m,forecast.current.wind_speed_10m]],
          footnote:(result.stale?'Saved forecast · provider unavailable. ':'')+forecast.timezone+'. Model guidance. '+(alerts.length?'Activity advisories: '+alerts.join(', ')+'.':'')+
            (i.cropWeatherContext?' Rain and humidity can prolong leaf wetness. Check recent field conditions and symptom patterns with a crop adviser before attributing a cause.':''),
          points:days.flatMap(day=>day.temperature_2m_max==null?[]:[{name:day.time,value:day.temperature_2m_max}]),unit:'°C'};
      }
    }
  }

  private async business(user:Identity,farm:Farm,i:Intent,filter:{from?:string;to?:string;fieldId?:string},language:string):Promise<Table> {
    if(i.tool==='scenario'&&(i.scenario?.kind==='equipment'||i.scenario?.kind==='break_even')) {
      await this.db.run(db=>this.access.require(db,farm.id,user.id,'manageFinances'));
      let context='';
      if(i.scenario.kind==='equipment') {
        const equipment=await this.resources.list(user,farm.id,ResourceKind.Equipment,true);
        const records=equipment.records as {name:string;machineryType:string;details?:{purchasePrice?:number;rentalCost?:number}}[];
        const matching=records.filter(row=>safeMatch([row.name,row.machineryType].join(' '),i.equipment));
        const observed=matching.filter(row=>typeof row.details?.purchasePrice==='number'||typeof row.details?.rentalCost==='number').slice(0,3)
          .map(row=>cell(row.name)+': '+[typeof row.details?.purchasePrice==='number'?'recorded purchase '+pkr(row.details.purchasePrice):'',
            typeof row.details?.rentalCost==='number'?'recorded rental '+pkr(row.details.rentalCost):''].filter(Boolean).join(', '));
        context=observed.length?'Historical equipment records: '+observed.join(' / ')+'. Confirm comparable current quotes and rental periods.':
          'Comparable current quotes are required.';
      }
      return scenarioReport(i.scenario,{revenue:0,expenses:0,sales:null,fertilizer:null,fuel:null,lostKg:null,pricePerKg:null,unpriced:false},i.metric,context,language);
    }
    const snapshot=await this.finances.snapshot(user,farm.id,filter);
    const rows=(snapshot.rows as OperatingEntry[]).filter(row=>row.bucket==='operating'&&(!i.crop || !!row.crop&&safeMatch(row.crop,i.crop)));
    const needHarvest=i.tool==='business'||i.scenario?.kind==='acreage'||i.scenario?.kind==='harvest_loss'||
      i.scenario?.kind==='selling_price'&&i.scenario.pricePerUnit!==undefined||i.scenario?.kind==='production'&&i.scenario.saleQuantityKg!==undefined;
    const harvests=needHarvest?((await this.finances.harvests(user,farm.id)) as (HarvestRecord&{fieldId:string})[]).filter(item=>
      (!filter.fieldId||item.fieldId===filter.fieldId)&&safeMatch(item.crop,i.crop)):[];
    if(i.tool==='scenario') {
      if(!i.scenario)return {title:'Hypothetical scenario',columns:[],rows:[],footnote:'Specify the assumption to change and the amount or percentage.'};
      if(!rows.length)return {title:'Hypothetical scenario',columns:[],rows:[],footnote:'A matching operating ledger baseline is required for this projection.'};
      const result=scenarioReport(i.scenario,makeBaseline(rows,harvests,i),i.metric,'',language);
      result.footnote=[result.footnote,await this.isDemo(farm.id)].filter(Boolean).join(' ');
      return result;
    }
    const broad=!i.businessFocus||['plan','growth','risk'].includes(i.businessFocus);
    const needsLand=broad||i.businessFocus==='land';
    const needsStock=!filter.fieldId&&!i.crop&&(broad||i.businessFocus==='inventory');
    const [fields,operations,stock]=await Promise.all([
      needsLand?this.fields(user,farm):[],
      needsLand?this.planning.summary(user,farm.id):null,
      needsStock?this.resources.list(user,farm.id,ResourceKind.Inventory,true):null,
    ]);
    const relevantFields=fields.filter(field=>!filter.fieldId||field.id===filter.fieldId);
    const activeIds=new Set(operations?.activeCrops.filter((crop:{cropName:string})=>safeMatch(crop.cropName,i.crop))
      .map((crop:{fieldId:string})=>crop.fieldId));
    const acres={saved:total(relevantFields,field=>field.hectares)*2.4710538147,
      active:total(relevantFields.filter(field=>activeIds.has(field.id)),field=>field.hectares)*2.4710538147};
    const result=businessReport(rows,harvests,snapshot.budgets,filter.fieldId||i.crop?[]:snapshot.loans,stock?.records??[],acres,i,language);
    const baseline=makeBaseline(rows,harvests,i);
    if(rows.length&&!baseline.unpriced)result.comparison=rounded(baseline.revenue-baseline.expenses);
    result.footnote=[result.footnote,await this.isDemo(farm.id)].filter(Boolean).join(' ');
    return result;
  }

  private async finance(user:Identity,farm:Farm,i:Intent,filter:{from?:string;to?:string;fieldId?:string}):Promise<Table> {
    const data=await this.finances.snapshot(user,farm.id,filter);
    const rows=(data.rows as Ledger[]).filter(row=>row.bucket==='operating');
    const income=total(rows.filter(row=>row.direction==='income'),row=>row.amount);
    const spend=total(rows.filter(row=>row.direction==='expense'),row=>row.amount);
    const categories=new Map<string,number>();
    for(const row of rows) if(row.direction==='expense'&&row.amount!==null) categories.set(row.category,(categories.get(row.category)??0)+row.amount);
    const value=i.metric==='revenue'?income:i.metric==='expenses'?spend:income-spend;
    const dateValues=new Map<string,number>();
    for(const row of rows) if(row.amount!=null) {
      if(i.metric==='revenue'&&row.direction!=='income'||i.metric==='expenses'&&row.direction!=='expense')continue;
      const month=row.date.slice(0,7);
      dateValues.set(month,(dateValues.get(month)??0)+row.amount*(i.metric==='expenses'||row.direction==='income'?1:-1));
    }
    const detail=[...categories].sort((a,b)=>b[1]-a[1]);
    return {title:i.metric==='revenue'?'Operating revenue':i.metric==='expenses'?'Operating expenses':i.metric==='profit'?'Operating profit':'Operating finances',
      columns:['Metric','Amount'],rows:rows.length?[['Operating revenue',money(income)],['Operating expenditure',money(spend)],['Operating profit',money(income-spend)],
        ...(i.metric==='expenses'?detail.map(([name,sum])=>[name,money(sum)]):[])]:[],
      points:rows.length?[{name:'Total',value:num(value)},...(i.chart==='pie'&&i.metric==='expenses'?detail.map(([name,value])=>({name,value:num(value)})):
        [...dateValues].sort(([a],[b])=>a.localeCompare(b)).map(([name,value])=>({name,value:num(value)})))]:[],unit:'PKR',
      footnote:'Matches Finances operating definitions. Loan proceeds, equipment assets and inventory purchases are outside operating totals. '+await this.isDemo(farm.id)};
  }

  private async isDemo(farm:string) {
    const [demo]=await this.db.run(db=>db.query("SELECT 1 FROM agripak.resource_demo_seeds WHERE farm_id=$1 AND record_counts ? 'phase8'",[farm]));
    return demo?'This farm contains tagged demonstration records. Totals can include both demo and other saved entries.':'';
  }
}
