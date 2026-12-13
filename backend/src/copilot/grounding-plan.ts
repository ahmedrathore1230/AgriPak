
import { chartRequest,namedFarms,normalize,relativeDates,resolveFarm } from './grounding-model.js';
import type { Farm,Grounding,Intent,Tool } from './grounding-model.js';
import { permitted,toolPermission } from './read-tools.js';
import {businessFocus,scenarioInputs} from './business-intent.js';

export function redactFarmNames(text:string,farms:Farm[]) {
  let result=text;
  const entries=farms.map((farm,index)=>({name:farm.name,key:'farm_ref_'+(index+1)})).sort((a,b)=>b.name.length-a.name.length);
  for(const entry of entries) {
    const escaped=entry.name.replace(/[.*+?^$${}()|[\]\\]/g,'\\$&');
    const short=escaped.replace(/ farms?$/i,'');
    if(short.length>2) result=result.replace(new RegExp('(?<![\\p{L}\\p{N}])'+short+'(?: farms?)?(?![\\p{L}\\p{N}])','giu'),entry.key);
  }
  return result;
}

function localTool(text:string):Tool|undefined {
  if(/\b(sales report|crop sales|produce sales|sold)\b|فروخت/i.test(text))return 'sales';
  if(/\b(revenue|profit\w*|munafa|expenses?|expenditure|income)\b|آمدنی|منافع|اخراجات/i.test(text))return 'finance';
  if(/\b(loan|loans|repayment|outstanding balance)\b|قرض/i.test(text))return 'loans';
  if(/\b(weather|forecast|mausam)\b|موسم/i.test(text))return 'weather';
  if(/\b(equipment|machinery|tractors?)\b/i.test(text))return 'equipment';
  if(/\b(inventory|stock|supplies|shortages)\b/i.test(text))return 'inventory';
  if(/\b(workforce|assignments|workers)\b/i.test(text))return 'workforce';
  if(/\b(budgets?|disbursements)\b/i.test(text))return 'budgets';
  if(/\b(resource requests?|fulfillment)\b/i.test(text))return 'requests';
  if(/\b(harvests?|production)\b/i.test(text))return 'harvest';
  if(/\b(acreage|land utilization|field details|acres)\b/i.test(text))return 'fields';
  if(/\b(crop cycles?|growing seasons?|active crops)\b/i.test(text))return 'crops';
  if(/\b(scheduled activities|activity schedule)\b/i.test(text))return 'activities';
  if(/\b(farm summary|farm overview|how many farms|farm count|list my farms)\b/i.test(text))return 'farm';
}

export function resolvePlan(text:string,reported:Intent,farms:Farm[],selected:string|null,previous?:Grounding) {
  const known=namedFarms(text,farms);
  const chart=chartRequest(text)??reported.chart;
  const dates=relativeDates(text);
  const yieldFollow=previous?.intent.tool==='yield'&&/\b(revenue|gross sales|price|baseline|kg|maund|tonne)\b/i.test(text);
  const weatherFollow=previous?.intent.tool==='disease'&&/\b(weather|rain|humidity|mausam)\b/i.test(text);
  const follow=Boolean(previous?.intent.tool && (chart||dates.from||yieldFollow||weatherFollow||/^\s*(what about|and|aur|or|us ka|اور)\b/i.test(text)
    ||previous.intent.scenario&&/^\s*(?:[\d+-]|assume|use|set|make it|purchase price|annual hours)/i.test(text)));
  const prior=follow?previous:undefined;
  const all=/\b(all (?:my |authorized )?farms|my farms|how many farms|farm count|most profitable|which farm|which of my farms|total (?:outstanding|agricultural)|across (?:the|my) farms)\b/i.test(text)
    ||reported.all===true;
  const specific=known.length>0||Boolean(reported.farms?.length)||/\b(my|our|the selected) farm\b|\bmy (?:total|inventory)\b/i.test(text);
  const report=/\b(report|balance|running low|shortages|how much|total|how many|show|list|which|compare|yesterday|tomorrow|available|kitna|kitni)\b/i.test(text);
  const local=(specific||all||report)&&!/^\s*(how (?:do|can|should) i|what is the best way)\b/i.test(text)?localTool(text):undefined;
  const scenario=scenarioInputs(text,reported.scenario,prior?.intent.scenario);
  const focus=businessFocus(text)??reported.businessFocus??prior?.intent.businessFocus;
  const yieldQuestion=/\b(?:predict|estimate|forecast)\b.{0,75}\b(?:harvest|yield|production)\b|\b(?:increase|improve) my yield\b|\bproduction kitni\b/i.test(text);
  const tool=weatherFollow?'weather':yieldQuestion||yieldFollow||reported.tool==='yield'?'yield':reported.tool==='disease'?'disease':scenario?'scenario':focus?'business':local??reported.tool??prior?.intent.tool;
  if(!tool)return {kind:'general'} as const;
  if(!scenario&&!focus&&!specific&&!all&&!report&&!prior && /^\s*(how (?:do|can|should) i|what is)\b/i.test(text) && !reported.tool)return {kind:'general'} as const;
  const requested=reported.farms??[];
  const names=requested.map(label=>resolveFarm(label,farms));
  if(names.some(result=>result.length>1))return {kind:'clarify',text:'Several farms match. Please use the full farm name from your AgriPak farm selector.'} as const;
  if(names.some(result=>!result.length))return {kind:'denied',text:'I can’t access one or more of the named farms. Choose a farm available in your account.'} as const;
  if(!known.length&&!names.length&&!all && /\b(?:at|for|of|did|compare|give me)\s+[\p{L}][\p{L} '-]{1,48}\s+farm\b/iu.test(text)
    && !/\b(my|our|this|the selected|your|a|the) farm\b/i.test(text)) {
    return {kind:'denied',text:'I can’t access the named farm. Choose a farm available in your account.'} as const;
  }
  const permission=toolPermission(tool);
  const explicit=[...new Map([...known,...names.flat()].map(farm=>[farm.id,farm])).values()];
  const matching=explicit.length?explicit:all?farms.filter(farm=>permitted(farm.role,permission)):
    prior?.farmIds.length?prior.farmIds.flatMap(id=>farms.filter(farm=>farm.id===id)):
    selected?farms.filter(farm=>farm.id===selected):farms.length===1?farms:[];
  if(prior&& !explicit.length&&!all&&matching.length!==prior.farmIds.length)
    return {kind:'denied',text:'Your current farm access no longer covers the previous report.'} as const;
  if(!matching.length) return all?{kind:'denied',text:'No farms in your account permit this report.'} as const:
    {kind:'clarify',missingFarm:true,text:'Select a farm or tell me which farm to use.'} as const;
  if(matching.some(farm=>!permitted(farm.role,permission)))return {kind:'denied',text:permission==='owner'?
    'This report requires the farm owner role. I can help with records your current role can access.':
    'Your current farm role does not permit this report.'} as const;
  if(matching.some(farm=>farm.role==='supervisor')&&(matching.length!==1||!['disease','yield','weather','crops','harvest'].includes(tool))) {
    return {kind:'denied',text:'Choose an assigned field for crop, harvest, yield or weather intelligence.'} as const;
  }
  if(matching.length>12)return {kind:'clarify',text:'Please name up to 12 farms for one report.'} as const;
  if(tool==='yield'&&matching.length!==1)return {kind:'clarify',text:'Name one farm and crop cycle for a yield estimate.'} as const;
  const metric=/\b(profit\w*|munafa)\b|منافع/i.test(text)?'profit':/\b(revenue|income)\b|آمدنی/i.test(text)?'revenue':
    /\b(expenses?|expenditure)\b|اخراجات/i.test(text)?'expenses':reported.metric??prior?.intent.metric??'summary';
  const intent={...prior?.intent,...Object.fromEntries(Object.entries(reported).filter(([,value])=>value!==undefined)),
    ...dates,tool,metric,chart,scenario,businessFocus:focus,cropWeatherContext:weatherFollow,
    equipment:reported.equipment??(scenario?.kind==='equipment'&&/\btractor\b/i.test(text)?'tractor':prior?.intent.equipment),
    farms:undefined,all:undefined} as Intent & {tool:Tool};
  if(tool==='yield') {
    const numbers=new Set(Array.from(text.matchAll(/[+-]?\d[\d,]*(?:\.\d+)?/g),match=>Number(match[0].replaceAll(',',''))));
    const supplied=reported.yieldInputs;
    const trusted={...prior?.intent.yieldInputs};
    if(supplied?.baseline!==undefined&&numbers.has(supplied.baseline)){
      trusted.baseline=supplied.baseline;trusted.baselineUnit=supplied.baselineUnit;
    }
    if(supplied?.price!==undefined&&numbers.has(supplied.price)){
      trusted.price=supplied.price;trusted.priceUnit=supplied.priceUnit;
    }
    if(supplied?.changePercent!==undefined&&(numbers.has(supplied.changePercent)||numbers.has(Math.abs(supplied.changePercent)))) trusted.changePercent=supplied.changePercent;
    else if(scenario?.percent!==undefined&&scenario.percent>=-100&&scenario.percent<=500)trusted.changePercent=scenario.percent;
    intent.yieldInputs=trusted;
  }
  if(intent.from&&intent.to&&intent.from>intent.to)return {kind:'clarify',text:'The start date follows the end date. Please clarify the date range.'} as const;
  if(tool!=='scenario'&&/\bcompare\b/i.test(normalize(text))&&matching.length<2)return {kind:'clarify',text:'Please name both farms to compare.'} as const;
  return {kind:'report',intent,farms:matching,permission} as const;
}
