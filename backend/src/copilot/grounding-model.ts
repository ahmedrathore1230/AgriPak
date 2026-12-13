
import {validateScenario} from './scenario.js';
import type {Scenario} from './scenario.js';
import type {YieldInputs} from './yield-model.js';

export const tools = ['farm','fields','crops','activities','requests','equipment','workforce','inventory','harvest','sales','finance','budgets','loans','weather','business','scenario','yield','disease'] as const;
export type Tool=typeof tools[number];
export type Metric='revenue'|'profit'|'expenses'|'summary';
export type Intent={tool?:Tool;farms?:string[];all?:boolean;field?:string;crop?:string;equipment?:string;
  from?:string;to?:string;metric?:Metric;chart?:'bar'|'line'|'pie';amount?:number;percentage?:number;
  scenario?:Scenario;businessFocus?:'costs'|'growth'|'crop'|'land'|'harvest'|'inventory'|'risk'|'budget'|'plan';yieldInputs?:YieldInputs;
  cropWeatherContext?:boolean};
export type Farm={id:string;name:string;role:string};
export type Chart={type:'bar'|'line'|'pie';title:string;unit:string;points:{name:string;value:number}[]};
export type Grounding={intent:Intent;farmIds:string[];permission:'read'|'owner'|'finance'|'operations'|'tasks';ownerFarmIds?:string[];fieldIds?:string[];chart?:Chart;sealed?:boolean};
export const financial=new Set<Tool>(['finance','sales','budgets','loans','business','scenario']);
export const normalize=(value:string)=>value.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const farmKey=(value:string)=>normalize(value).replace(/ farms?$/,'');
const escape=(word:string)=>word.replace(/[.*+?^$${}()|[\]\\]/g,'\\$&');
export function namedFarms(text:string,farms:Farm[]) {
  const hay=normalize(text);
  return farms.filter(farm=>{
    const name=farmKey(farm.name);
    return name.length>2 && new RegExp('(?:^| )'+escape(name)+'(?: |$)','u').test(hay);
  });
}
export function resolveFarm(label:string,farms:Farm[]) {
  if(/^farm_ref_\d+$/i.test(label)) return farms[Number(label.split('_').at(-1))-1]?[farms[Number(label.split('_').at(-1))-1]]:[];
  const value=farmKey(label);
  if(!value)return [];
  const exact=farms.filter(farm=>farmKey(farm.name)===value);
  if(exact.length)return exact;
  const prefixes=farms.filter(farm=>farmKey(farm.name).startsWith(value+' '));
  if(prefixes.length||value.length<5)return prefixes;
  return farms.filter(farm=>oneEdit(value,farmKey(farm.name)));
}
function oneEdit(left:string,right:string) {
  if(left.length>right.length)return oneEdit(right,left);
  if(right.length-left.length>1)return false;
  let start=0;
  while(start<left.length&&left[start]===right[start])start++;
  if(left.length!==right.length)return left.slice(start)===right.slice(start+1);
  return left.slice(start+1)===right.slice(start+1) ||
    left[start]===right[start+1]&&left[start+1]===right[start]&&left.slice(start+2)===right.slice(start+2);
}
const dateString=(date:Date)=>date.toISOString().slice(0,10);
export function relativeDates(text:string,now=new Date()):{from?:string;to?:string} {
  const day=new Date(dateString(new Date(+now+5*3600000))+'T00:00:00Z');
  const y=day.getUTCFullYear(),m=day.getUTCMonth(),d=day.getUTCDate();
  if(/\blast month\b|\bpichl[aeiy]+ mah[iy]n[aeiy]+\b|پچھلے مہینے/i.test(text)) return {from:dateString(new Date(Date.UTC(y,m-1,1))),to:dateString(new Date(Date.UTC(y,m,0)))};
  if(/\bthis month\b|اس مہینے/i.test(text)) return {from:dateString(new Date(Date.UTC(y,m,1))),to:dateString(day)};
  if(/\blast year\b|گزشتہ سال/i.test(text)) return {from:(y-1)+'-01-01',to:(y-1)+'-12-31'};
  if(/\bthis year\b|اس سال/i.test(text)) return {from:y+'-01-01',to:dateString(day)};
  if(/\btomorrow\b|آنے والے کل/i.test(text)) {const next=dateString(new Date(Date.UTC(y,m,d+1)));return {from:next,to:next};}
  if(/\byesterday\b|گزشتہ کل/i.test(text)) {const last=dateString(new Date(Date.UTC(y,m,d-1)));return {from:last,to:last};}
  const days=text.match(/\blast (\d{1,3}) days?\b/i);
  if(days && Number(days[1])>0) return {from:dateString(new Date(Date.UTC(y,m,d-Number(days[1])+1))),to:dateString(day)};
  if(/\btoday\b|\baaj\b|آج/i.test(text)) return {from:dateString(day),to:dateString(day)};
  return {};
}
export const validDay=(value:unknown):value is string=>typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value+'T00:00:00Z')) && dateString(new Date(value+'T00:00:00Z'))===value;
const token=(value:unknown)=>typeof value==='string' && value.trim().length<=100? value.trim() || undefined:undefined;
export function validateIntent(raw:unknown):Intent {
  const i=raw && typeof raw==='object'?raw as Record<string,unknown>:{};
  return {
    tool:tools.includes(i.tool as Tool)?i.tool as Tool:undefined,
    farms:Array.isArray(i.farms)?i.farms.slice(0,12).map(token).filter((value):value is string=>Boolean(value)):undefined,
    all:i.all===true,field:token(i.field),crop:token(i.crop),equipment:token(i.equipment),
    from:validDay(i.from)?i.from:undefined,to:validDay(i.to)?i.to:undefined,
    metric:['summary','revenue','expenses','profit'].includes(String(i.metric))?i.metric as Metric:undefined,
    chart:['bar','line','pie'].includes(String(i.chart))?i.chart as Intent['chart']:undefined,
    amount:typeof i.amount==='number'&&Number.isFinite(i.amount)?i.amount:undefined,
    percentage:typeof i.percentage==='number'&&Number.isFinite(i.percentage)?i.percentage:undefined,
    scenario:validateScenario(i.scenario),
    yieldInputs:validateYieldInputs(i.yieldInputs),
    businessFocus:['costs','growth','crop','land','harvest','inventory','risk','budget','plan'].includes(String(i.businessFocus))
      ? i.businessFocus as Intent['businessFocus']:undefined,
  };
}
function validateYieldInputs(raw:unknown):YieldInputs|undefined {
  if(!raw||typeof raw!=='object')return;
  const data=raw as Record<string,unknown>;
  const unit=(value:unknown)=>value==='kg'||value==='tonne'||value==='maund'?value:undefined;
  const bounded=(value:unknown,min:number,max:number)=>typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max?value:undefined;
  return {baseline:bounded(data.baseline,.0001,100000),baselineUnit:unit(data.baselineUnit),
    price:bounded(data.price,0,100000000),priceUnit:unit(data.priceUnit),changePercent:bounded(data.changePercent,-100,500)};
}
export function chartRequest(text:string):Intent['chart'] {
  if(/\bpie chart\b/i.test(text))return 'pie';
  if(/\bline chart\b|\btrend\b/i.test(text))return 'line';
  if(/\b(graph|chart|plot)\b|گراف|چارٹ/i.test(text))return 'bar';
}
