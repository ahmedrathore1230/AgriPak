
import {inputLimits} from './scenario.js';
import type {Scenario} from './scenario.js';
import type {Intent} from './grounding-model.js';

export function businessFocus(text:string):Intent['businessFocus'] {
  if(/\b(historical crop profitability|crop profit(?:ability)?|profitability by crop)\b/i.test(text))return 'crop';
  if(/\b(land utilization|unused land|cultivated area)\b/i.test(text))return 'land';
  if(/\b(harvest losses|post.harvest loss)\b/i.test(text))return 'harvest';
  if(/\b(budget utilization|loan repayment analysis)\b/i.test(text))return 'budget';
  if(/\b(risk assessment|operational risks?|financial risks?)\b/i.test(text))return 'risk';
  if(/\b(inventory (?:optimization|optimi[sz]e)|resource optimization)\b/i.test(text))return 'inventory';
  if(/\b(growth potential|grow revenue|revenue growth strateg\w+)\b/i.test(text))return 'growth';
  if(/\b(reduce|cut|lower|save on)\b.{0,30}\b(expenses|costs|expenditure)\b/i.test(text))return 'costs';
  if(/\b(strategy|business plan|improve profit\w*|improvement plan|profitability improvement)\b/i.test(text))return 'plan';
}
export function scenarioInputs(text:string,reported?:Scenario,prior?:Scenario):Scenario|undefined {
  text=text.replace(/[\u0660-\u0669\u06f0-\u06f9]/g,digit=>String(digit.charCodeAt(0)&15));
  const match=text.match(/([+−-]?\d[\d,]*(?:\.\d+)?)\s*(?:%|percent\b|فیصد)/iu);
  let percent=match?Number(match[1].replaceAll(',','').replace('−','-')):undefined;
  const reduced=/\b(reduce|decrease|lower|fall|drop|cut|kam)\b|کم/i.test(text);
  const hypothetical=/\b(what if|simulate|scenario|suppose|assuming|change[sd]?|increase[sd]?|decrease[sd]?|reduce[sd]?|raise[sd]?|drop[sd]?|fall[sd]?|barha|kam)\b|بڑھ|کم/i.test(text);
  const kind = /\b(break[ -]even)\b/i.test(text)&&!/\b(rent|tractor|machinery)\b/i.test(text)?'break_even':
    /\b(buy|purchase|payback)\b.{0,45}\b(rent|tractor|equipment|machinery)\b|\b(rent|tractor|equipment|machinery)\b.{0,45}\b(buy|purchase|payback)\b/i.test(text)?'equipment':
    /\b(add|additional|expand)\b.{0,38}\bacres?\b/i.test(text)?'acreage':
    percent!==undefined&&/\b(harvest loss\w*|post.harvest loss\w*)\b/i.test(text)?'harvest_loss':
    hypothetical&&percent!==undefined&&/\bfertilizer\b/i.test(text)?'fertilizer':
    hypothetical&&percent!==undefined&&/\b(fuel|diesel)\b/i.test(text)?'fuel':
    hypothetical&&percent!==undefined&&/\b(price\w*|selling price)\b/i.test(text)?'selling_price':
    hypothetical&&percent!==undefined&&/\b(yield|production|output|quantity)\b/i.test(text)?'production':
    hypothetical&&percent!==undefined&&/\b(costs?|expenses?|expenditure)\b/i.test(text)?'operating_cost':
    percent!==undefined&&/\b(profit\w*|munafa)\b|منافع/i.test(text)?'profit_target':
    percent!==undefined&&/\b(revenue|income|aamdani)\b|آمدنی/i.test(text)?'revenue_target':
    reported?.kind??prior?.kind;
  if(!kind)return;
  if(percent!==undefined&&reduced&&kind!=='harvest_loss')percent=-Math.abs(percent);
  const result:Scenario={...(prior?.kind===kind?prior:{}),kind};
  if(percent!==undefined)result.percent=percent;
  // Model-extracted inputs must be present literally in this user turn. Prior confirmed inputs are the only inherited assumptions.
  const numbers=new Set(Array.from(text.matchAll(/-?\d[\d,]*(?:\.\d+)?\s*(million\b|lakh\b|crore\b|thousand\b|k\b)?/gi),match=>{
    const scale:Record<string,number>={million:1e6,lakh:1e5,crore:1e7,thousand:1e3,k:1e3};
    return Number(match[0].trim().replace(/\s*[a-z]+$/i,'').replaceAll(',',''))*(scale[match[1]?.toLowerCase()]??1);
  }));
  if(reported?.kind===kind) {
    if(percent===undefined&&reported.percent!==undefined&&(numbers.has(reported.percent)||numbers.has(Math.abs(reported.percent))))result.percent=reported.percent;
    for(const key of Object.keys(inputLimits) as (keyof typeof inputLimits)[]) {
      const value=reported[key];
      if(value!==undefined&&numbers.has(value))result[key]=value;
    }
  }
  return result;
}
