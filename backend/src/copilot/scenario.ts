
export const scenarioKinds = ['selling_price','production','operating_cost','fertilizer','fuel','acreage','harvest_loss',
  'revenue_target','profit_target','equipment','break_even'] as const;
type ScenarioKind = typeof scenarioKinds[number];
export const inputLimits = {purchasePrice:1e12,annualOwnershipCost:1e12,rentPerHour:1e8,annualHours:8760,
  years:40,fixedCosts:1e12,pricePerUnit:1e8,variableCostPerUnit:1e8,addedAcres:1000000,
  yieldKgPerAcre:100000,costPerAcre:1e9,saleQuantityKg:1e9,targetAmount:1e12} as const;
export type Scenario = {kind:ScenarioKind;percent?:number} & Partial<Record<keyof typeof inputLimits,number>>;
export type Baseline = {revenue:number;expenses:number;sales:number|null;fertilizer:number|null;fuel:number|null;
  lostKg:number|null;pricePerKg:number|null;unpriced:boolean;soldKg?:number};
type Result = {ok:false;message:string}|{ok:true;assumptions:string[];revenue:number;expenses:number;target?:string};
export const pkr = (value:number) => 'PKR '+value.toLocaleString('en-PK',{minimumFractionDigits:2,maximumFractionDigits:2});
export const rounded = (number:number) => Math.round(number*100)/100;
const missing = (message:string):Result => ({ok:false,message});
const standard = 'Other operating revenue and expenses remain at their recorded baseline unless specified.';

export function validateScenario(raw:unknown):Scenario|undefined {
  if(!raw||typeof raw!=='object')return;
  const source=raw as Record<string,unknown>;
  if(!scenarioKinds.includes(source.kind as ScenarioKind))return;
  const result:Scenario={kind:source.kind as ScenarioKind};
  if(typeof source.percent==='number')result.percent=source.percent;
  for(const key of Object.keys(inputLimits) as (keyof typeof inputLimits)[]) {
    const value=source[key];
    if(typeof value==='number')result[key]=value;
  }
  return result;
}
export function inputError(s:Scenario):string|undefined {
  if(s.percent!==undefined && (!Number.isFinite(s.percent)||s.percent < -100||s.percent > 1000)) {
    return 'Use a percentage between −100% and +1,000%.';
  }
  for(const key of Object.keys(inputLimits) as (keyof typeof inputLimits)[]) {
    const value=s[key];
    if(value!==undefined&&(!Number.isFinite(value)||value<0||value>inputLimits[key]))return 'The scenario value for '+key+' is outside the supported range.';
  }
}
export function project(b:Baseline,s:Scenario):Result {
  const error=inputError(s);
  if(error)return missing(error);
  if(s.kind==='equipment'||s.kind==='break_even')return missing('This calculation requires its own comparison inputs.');
  if(b.unpriced)return missing('Some operating entries lack prices. Complete those records before projecting a full operating result.');
  let revenue=b.revenue,expenses=b.expenses;
  const assumptions=[standard];
  let target:string|undefined;
  const pct=s.percent;
  const rate=(pct??0)/100;
  const absolute=s.kind==='selling_price'&&s.pricePerUnit!==undefined||s.kind==='production'&&s.saleQuantityKg!==undefined||
    (s.kind==='revenue_target'||s.kind==='profit_target')&&s.targetAmount!==undefined;
  if(s.kind!=='acreage'&&pct===undefined&&!absolute)return missing('Specify the percentage change and whether it increases or decreases.');
  switch(s.kind) {
    case 'selling_price':
    case 'production':
      if(b.sales===null)return missing('No crop sales match this scope. A recorded sales baseline is required.');
      if(absolute) {
        if(!b.soldKg||!b.pricePerKg)return missing('An absolute selling price or volume requires realized sales for one crop.');
        const price=s.kind==='selling_price'?s.pricePerUnit!:b.pricePerKg;
        const kg=s.kind==='production'?s.saleQuantityKg!:b.soldKg;
        revenue+=price*kg-b.sales;
        assumptions.push('One crop: '+kg+' kg sold at '+pkr(price)+'/kg. Additional variable costs are excluded.');
        break;
      }
      revenue+=b.sales*rate;
      assumptions.push(s.kind==='selling_price'
        ? 'Recorded crop sales prices change by '+pct+'% at the same quantity sold.'
        : 'Quantity sold changes by '+pct+'% at the same realized selling prices and crop mix. This assumes the extra output can be sold. Variable cost changes require a separate estimate.');
      break;
    case 'operating_cost':
      expenses+=b.expenses*rate;
      assumptions.push('All recorded operating expenses change by '+pct+'%.');
      break;
    case 'fuel':
    case 'fertilizer': {
      const cost=b[s.kind];
      if(cost===null)return missing('No priced operating expenses are linked to '+s.kind+' in this period. Stock purchases alone are excluded from this baseline.');
      expenses+=cost*rate;
      assumptions.push('Only the '+pkr(cost)+' of identified '+s.kind+' expenses changes by '+pct+'%. Usage stays constant.');
      break;
    }
    case 'acreage':
      if(!s.addedAcres||!s.yieldKgPerAcre||s.costPerAcre===undefined||!(s.pricePerUnit??b.pricePerKg))return missing(
        'Provide added acres, expected kg per acre, marginal PKR per acre, and a PKR/kg sale price. A single crop’s realized sales price can supply the price.');
      revenue+=s.addedAcres*s.yieldKgPerAcre*(s.pricePerUnit??b.pricePerKg!);
      expenses+=s.addedAcres*s.costPerAcre;
      assumptions.push(s.addedAcres+' added acres × '+s.yieldKgPerAcre+' kg/acre × '+pkr(s.pricePerUnit??b.pricePerKg!)+'/kg. Marginal cost is '+pkr(s.costPerAcre)+'/acre. All additional output sells.');
      break;
    case 'harvest_loss':
      if(rate<0||rate>1)return missing('Use a loss reduction between 0% and 100% of recorded losses.');
      if(b.lostKg===null||!(s.pricePerUnit??b.pricePerKg))return missing('Recorded harvest losses and a single crop’s realized PKR/kg price or your price assumption are required.');
      revenue+=b.lostKg*rate*(s.pricePerUnit??b.pricePerKg!);
      assumptions.push(pct+'% of '+b.lostKg+' kg of losses is recovered and sold at '+pkr(s.pricePerUnit??b.pricePerKg!)+'/kg. Additional handling costs are excluded.');
      break;
    case 'revenue_target':
      if(!absolute&&(b.revenue<=0||rate<0))return missing('A positive historical revenue baseline and a nonnegative growth percentage are required. You can use an absolute revenue goal instead.');
      revenue=s.targetAmount??b.revenue*(1+rate);
      if(revenue<b.revenue)return missing('A revenue growth target must be at least the recorded baseline.');
      target='Reaching this goal requires '+pkr(revenue-b.revenue)+' in additional operating revenue.';
      assumptions.push('Target is '+(absolute?pkr(revenue):pct+'% above recorded operating revenue')+'. Costs are held flat.');
      break;
    case 'profit_target': {
      const profit=b.revenue-b.expenses;
      if(!absolute&&(profit<=0||rate<0))return missing('Percentage growth needs positive historical profit. For a loss or zero baseline, specify an absolute PKR profit target.');
      const improvement=absolute?s.targetAmount!-profit:profit*rate;
      if(improvement<0)return missing('A profit growth target must be at least the recorded baseline.');
      revenue+=improvement;
      target='Required operating profit improvement: '+pkr(improvement)+'. At flat sales, the equivalent reduction in expenses is the same amount if achievable.';
      assumptions.push('This target adds the required improvement to revenue at unchanged expenses.');
      break;
    }
  }
  return {ok:true,revenue:rounded(revenue),expenses:rounded(expenses),assumptions,target};
}
export function breakEven(s:Scenario) {
  const error=inputError(s);
  if(error)return {message:error};
  const {fixedCosts,pricePerUnit,variableCostPerUnit}=s;
  if(fixedCosts===undefined||pricePerUnit===undefined||variableCostPerUnit===undefined)
    return {message:'Provide fixed costs for one period, selling price per unit and variable cost per unit in PKR.'};
  const margin=rounded(pricePerUnit-variableCostPerUnit);
  if(margin<=0)return {message:'No finite break-even volume. The assumed price must exceed variable cost per unit.'};
  return {units:Math.ceil(fixedCosts/margin),margin,fixedCosts,pricePerUnit,variableCostPerUnit};
}
export function equipmentCosts(s:Scenario) {
  const error=inputError(s);
  if(error)return {message:error};
  const {purchasePrice,annualOwnershipCost,rentPerHour,annualHours,years}=s;
  if(!purchasePrice||annualOwnershipCost===undefined||!rentPerHour||!annualHours||!years)
    return {message:'Provide purchase price, annual cash cost of ownership, rent per hour, expected annual hours and a comparison period in years.'};
  const annualRent=rentPerHour*annualHours;
  const annualSavings=annualRent-annualOwnershipCost;
  const buy=purchasePrice+annualOwnershipCost*years;
  const rent=annualRent*years;
  return {buy,rent,savings:rent-buy,years,annualRent,annualOwnershipCost,purchasePrice,rentPerHour,annualHours,
    payback:annualSavings>0?purchasePrice/annualSavings:null,
    breakEvenHours:(purchasePrice/years+annualOwnershipCost)/rentPerHour};
}
