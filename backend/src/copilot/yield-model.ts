
import {BadRequestException} from '@nestjs/common';

export const yieldUnits={kg:1,tonne:1000,maund:40} as const;
export type YieldUnit=keyof typeof yieldUnits;
export type HarvestSample={cycleId:string;fieldId:string;crop:string;date:string;kg:number;lossKg:number;acres:number;
  sales?:{date:string;amount:number;kg:number}[]};
export type YieldInputs={from?:string;to?:string;baseline?:number;baselineUnit?:YieldUnit;price?:number;priceUnit?:YieldUnit;changePercent?:number;cultivatedAcres?:number};
const round=(value:number)=>Math.round(value*100)/100;
const within=(date:string,input:YieldInputs)=>(!input.from||date>=input.from)&&(!input.to||date<=input.to);

export function estimateYield(harvests:HarvestSample[],target:{id:string;fieldId:string;crop:string;acres:number},
  input:YieldInputs,eligible:ReadonlySet<string>,sameVariety:ReadonlySet<string>) {
  if(input.from&&input.to&&input.from>input.to)throw new BadRequestException('Start date must precede the end date.');
  if(!(target.acres>0))throw new BadRequestException('Save positive field acreage before estimating production.');
  const acres=input.cultivatedAcres??target.acres;
  if(!Number.isFinite(acres)||acres<=0||acres>target.acres+0.000001)throw new BadRequestException('Cultivated acres must be positive and within the saved field acreage.');
  const matching=harvests.filter(row=>row.cycleId!==target.id&&eligible.has(row.cycleId)&&within(row.date,input));
  const groups=new Map<string,HarvestSample[]>();
  for(const row of matching)groups.set(row.cycleId,[...(groups.get(row.cycleId)??[]),row]);
  const comparable=[...groups].flatMap(([cycleId,rows])=>{
    const acres=rows[0].acres,fieldId=rows[0].fieldId;
    // Avoid misleading cycle totals if acreage changed across entries.
    if(!(acres>0)||rows.some(row=>row.acres!==acres))return [];
    const kg=rows.reduce((sum,row)=>sum+row.kg-row.lossKg,0);
    const losses=rows.reduce((sum,row)=>sum+row.lossKg,0);
    const sales=rows.flatMap(row=>(row.sales??[]).filter(sale=>within(sale.date,input)));
    return [{cycleId,fieldId,date:rows.map(row=>row.date).sort().at(-1)!,kg,losses,yield:kg/acres,sales}];
  });
  const onField=comparable.filter(row=>row.fieldId===target.fieldId);
  const onVariety=onField.filter(row=>sameVariety.has(row.cycleId));
  const farmVariety=comparable.filter(row=>sameVariety.has(row.cycleId));
  const candidates=onVariety.length>=2?onVariety:onField.length>=2?onField:farmVariety.length>=2?farmVariety:comparable;
  const scope=candidates===onVariety?'same field and variety':candidates===onField?'same field':candidates===farmVariety?'same farm and variety':'same farm and crop';
  const history=candidates.sort((a,b)=>b.date.localeCompare(a.date)).slice(0,12);
  const observed=history.map(row=>row.yield).sort((a,b)=>a-b);
  if(input.baseline===undefined&&observed.length<2) {
    return {status:'insufficient' as const,sampleCount:observed.length,message:'At least two comparable completed harvest cycles are needed. Enter an explicit yield per acre to calculate a user-assumption scenario.'};
  }
  const median=(observed[Math.floor((observed.length-1)/2)]+observed[Math.ceil((observed.length-1)/2)])/2;
  const manual=input.baseline!==undefined;
  const yieldKgPerAcre=manual?input.baseline!*yieldUnits[input.baselineUnit??'kg']:median;
  const sales=history.flatMap(row=>row.sales);
  const soldKg=sales.reduce((sum,row)=>sum+row.kg,0);
  const salesValue=sales.reduce((sum,row)=>sum+row.amount,0);
  const pricePerKg=input.price!==undefined?input.price/yieldUnits[input.priceUnit??'kg']:soldKg>0?salesValue/soldKg:null;
  const scenario=(label:string,rate:number)=>{
    const productionKg=rate*acres;
    return {label,yieldKgPerAcre:round(rate),productionKg:round(productionKg),grossRevenue:pricePerKg===null?null:round(productionKg*pricePerKg)};
  };
  const baseline=scenario('Baseline',yieldKgPerAcre);
  const range=!manual&&observed.length>=3?[scenario('Lower observed yield',observed[0]),scenario('Upper observed yield',observed.at(-1)!)]:[];
  const alternative=input.changePercent===undefined?null:scenario('User-proposed yield change',yieldKgPerAcre*(1+input.changePercent/100));
  if(baseline.productionKg>=1e12||range.some(row=>row.productionKg>=1e12)||(alternative?.productionKg??0)>=1e12) {
    throw new BadRequestException('The estimated production exceeds the supported range.');
  }
  return {status:'estimated' as const,sampleCount:history.length,scope,cultivatedAcres:acres,baseline,range,alternative,pricePerKg:pricePerKg===null?null:Number(pricePerKg.toFixed(6)),
    priceSource:input.price!==undefined?'user assumption':pricePerKg!==null?'weighted recorded sales':'unavailable',
    method:(manual?'User-provided net yield per acre':'Median comparable cycle net yield per acre')+' × '+(input.cultivatedAcres===undefined?'saved field acreage':'user-provided cultivated acreage'),
    historical:history.map(row=>({date:row.date,productionKg:round(row.kg),yieldKgPerAcre:round(row.yield),
      lossesKg:round(row.losses),recordedRevenue:row.sales.length?round(row.sales.reduce((sum,sale)=>sum+sale.amount,0)):null})),
    assumptions:['Net production subtracts recorded losses. Weather and operational evidence are shown as risks without changing yield.',
      'Gross sales assume all net production sells at the stated price. Costs, profit and future prices are outside this estimate.',
      'Lower and upper cases use observed comparable yields. They are scenarios without statistical confidence bounds.']};
}
