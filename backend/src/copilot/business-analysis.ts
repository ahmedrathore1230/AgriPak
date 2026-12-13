
import type {Intent} from './grounding-model.js';
import type {Table} from './read-tools.js';
import {breakEven,equipmentCosts,pkr,project,rounded} from './scenario.js';
import type {Baseline,Scenario} from './scenario.js';

export type OperatingEntry = {direction:string;category:string;amount:number|null;bucket:string;crop?:string|null;inventoryKind?:string|null;payment?:string};
export type HarvestRecord = {crop:string;date:string;kg:number;lossKg:number;sales?:{date:string;kg:number;amount:number}[]};
type Budget = {approved:number;disbursed:number;utilized:number;remaining:number};
type Loan = {outstanding:number;overdue:number};
type Stock = {name:string;stock:number;minimumStock:number;unit:string};
const amount = (rows:OperatingEntry[])=>rows.reduce((sum,row)=>sum+(row.amount??0),0);
const inPeriod=(day:string,i:Intent)=>(!i.from||day>=i.from)&&(!i.to||day<=i.to);
function categoryAmount(rows:OperatingEntry[],kind:string) {
  const matches=rows.filter(row=>row.inventoryKind===kind || (kind==='fuel'?/\b(fuel|diesel|petrol)\b/i:/\bfertili[sz]er\b/i).test(row.category));
  return matches.length&&matches.every(row=>row.amount!=null)?amount(matches):null;
}
export function makeBaseline(rows:OperatingEntry[],harvests:HarvestRecord[],intent:Intent):Baseline {
  const operating=rows.filter(row=>row.bucket==='operating');
  const revenue=operating.filter(row=>row.direction==='income'),expenses=operating.filter(row=>row.direction==='expense');
  const sales=revenue.filter(row=>row.category==='Produce sales');
  const harvested=harvests.filter(h=>inPeriod(h.date,intent));
  const sold=harvests.flatMap(h=>(h.sales??[]).filter(s=>inPeriod(s.date,intent)).map(s=>({...s,crop:h.crop})));
  const soldKg=sold.reduce((sum,s)=>sum+s.kg,0);
  const oneCrop=new Set([...sold.map(s=>s.crop),...harvested.map(h=>h.crop)]).size===1;
  return {revenue:amount(revenue),expenses:amount(expenses),sales:sales.length?amount(sales):null,
    fertilizer:categoryAmount(expenses,'fertilizer'),fuel:categoryAmount(expenses,'fuel'),
    lostKg:harvested.length?harvested.reduce((sum,h)=>sum+h.lossKg,0):null,
    pricePerKg:oneCrop&&soldKg>0?sold.reduce((sum,s)=>sum+s.amount,0)/soldKg:null,soldKg,
    unpriced:operating.some(row=>row.amount===null)};
}
const unavailable=(title:string,message:string):Table=>({title,columns:[],rows:[],footnote:message});
const change=(before:number,after:number)=>before===0?'Unavailable at zero baseline':rounded((after-before)/Math.abs(before)*100)+'%';

export function scenarioReport(s:Scenario,b:Baseline,metric:Intent['metric'],equipmentContext='',language='en'):Table {
  const heading=language==='ur'?'مفروضاتی مالی منظرنامہ':language==='roman'?'Farzi maali manzarnama':'Hypothetical financial scenario';
  if(s.kind==='equipment') {
    const result=equipmentCosts(s);
    if('message' in result)return unavailable(heading,result.message+(equipmentContext?' '+equipmentContext:''));
    return {title:heading+' · Buy versus rent',columns:['Comparison','Hypothetical result'],rows:[
      ['Buy total',pkr(result.buy)],['Rent total',pkr(result.rent)],['Rent total minus buy total',pkr(result.savings)],
      ['Simple payback',result.payback===null?'Unavailable without positive annual savings':rounded(result.payback)+' years'],
      ['Break-even usage',rounded(result.breakEvenHours)+' hours per year']],
      points:[{name:'Buy',value:rounded(result.buy)},{name:'Rent',value:rounded(result.rent)}],unit:'PKR',
      footnote:'Inputs: '+pkr(result.purchasePrice)+' purchase, '+pkr(result.annualOwnershipCost)+' annual ownership cash cost, '+pkr(result.rentPerHour)+
        '/hour × '+result.annualHours+' hours/year, over '+result.years+' years. Simple cash comparison excludes resale, financing, taxes and discounting. '+equipmentContext};
  }
  if(s.kind==='break_even') {
    const result=breakEven(s);
    if(result.message!==undefined)return unavailable(heading,result.message);
    return {title:heading+' · Break-even',columns:['Measure','Hypothetical result'],rows:[
      ['Fixed costs',pkr(result.fixedCosts)],['Selling price per unit',pkr(result.pricePerUnit)],['Variable cost per unit',pkr(result.variableCostPerUnit)],
      ['Contribution per unit',pkr(result.margin)],['Break-even volume',result.units+' units']],
      points:[{name:'Revenue at break-even',value:rounded(result.units*result.pricePerUnit)},
        {name:'Costs at break-even',value:rounded(result.fixedCosts+result.units*result.variableCostPerUnit)}],unit:'PKR',
      footnote:'Fixed costs ÷ contribution per unit, rounded up. Assumes one product and constant unit economics for the period.'};
  }
  const result=project(b,s);
  if(!result.ok)return unavailable(heading,result.message);
  const comparison:[string,number,number][]=[['Revenue',b.revenue,result.revenue],['Operating expenses',b.expenses,result.expenses],
    ['Operating profit',b.revenue-b.expenses,rounded(result.revenue-result.expenses)]];
  const selected=comparison[metric==='revenue'||s.kind==='revenue_target'&&metric!=='profit'?0:metric==='expenses'?1:2];
  const action=s.kind==='profit_target'||s.kind==='revenue_target'
    ? 'First compare buyer quotes and crop grades. Next check saleable inventory, storage and delivery capacity. Track realized price, volume and incremental costs before committing expenditure.'
    : 'Track realized selling price, cost and volume separately to see which assumption drives the outcome.';
  return {title:heading,columns:['Measure','Recorded baseline','Projected','Absolute change','Percent change'],
    rows:comparison.map(([label,before,after])=>[label,pkr(before),pkr(after),pkr(after-before),change(before,after)]),
    points:[{name:'Recorded '+selected[0].toLowerCase(),value:rounded(selected[1])},{name:'Projected '+selected[0].toLowerCase(),value:selected[2]}],unit:'PKR',
    footnote:[...result.assumptions,result.target,action,'This comparison is a projection. Percent change uses the absolute baseline.'].filter(Boolean).join(' ')};
}

export function businessReport(rows:OperatingEntry[],harvests:HarvestRecord[],budgets:Budget[],loans:Loan[],stock:Stock[],
  acres:{saved:number;active:number},intent:Intent,language:string):Table {
  const b=makeBaseline(rows,harvests,intent);
  const out:Table={title:language==='ur'?'کاروباری تجزیہ':language==='roman'?'Karobari tajziya':'Business intelligence',columns:['Opportunity','Recorded evidence','Action and resources','Financial impact or risk'],rows:[]};
  const focus=intent.businessFocus;
  const selected=(name:string)=>!focus||focus==='plan'||focus==='growth'||focus==='risk'||focus===name;
  if(focus==='crop') {
    const byCrop=[...new Set(rows.flatMap(row=>row.crop?[row.crop]:[]))];
    return {title:'Historical crop profitability',columns:['Recorded crop','Attributed revenue','Attributed expenses','Attributed operating margin'],
      rows:byCrop.map(crop=>{
        const linked=rows.filter(row=>row.crop===crop);
        const revenue=amount(linked.filter(row=>row.direction==='income')),cost=amount(linked.filter(row=>row.direction==='expense'));
        return [crop,pkr(revenue),pkr(cost),linked.some(row=>row.amount===null)?'Unpriced entries':pkr(revenue-cost)];
      }),footnote:'Uses only entries linked to a crop cycle. Unallocated expenses: '+pkr(amount(rows.filter(row=>!row.crop&&row.direction==='expense')))+
        '. This is an attributed margin, without a modeled allocation of overhead.'};
  }
  const expenseGroups=new Map<string,number>();
  for(const row of rows)if(row.direction==='expense'&&row.amount!==null)expenseGroups.set(row.category,(expenseGroups.get(row.category)??0)+row.amount);
  const expensePoints=[...expenseGroups].sort((a,b)=>b[1]-a[1]).map(([name,value])=>({name,value:rounded(value)}));
  const first=expensePoints[0];
  const recordedIncome=rows.filter(row=>row.direction==='income');
  if(selected('costs')&&first)out.rows.push(['Review largest operating expense',first.name+' · '+pkr(first.value),
    'Review invoices, quantities and supplier quotes. Assign an owner to track realized savings.',
    'A 1% reduction in this category alone would save '+pkr(first.value*.01)+'. This is sensitivity, with other costs held flat.']);
  const unpaid=amount(recordedIncome.filter(row=>row.payment==='unpaid'));
  if(selected('growth')&&recordedIncome.length)out.rows.push(['Improve sales realization',pkr(b.revenue)+' operating revenue · '+pkr(unpaid)+' unpaid',
    'Compare realized crop prices, grade and delivery terms. Confirm buyer demand before increasing output.',
    'Collecting overdue sales improves cash flow without adding operating revenue. New sales impact needs buyer prices and volumes.']);
  if(selected('harvest')&&b.lostKg!==null&&b.lostKg>0) {
    const impact=b.pricePerKg!==null?'Recovering 1% of recorded losses at the realized price would add '+pkr(b.lostKg*.01*b.pricePerKg)+' before handling costs.':'A realized crop price is required to estimate the impact.';
    out.rows.push(['Reduce harvest losses',rounded(b.lostKg)+' kg recorded','Measure losses at harvest and storage. Pilot handling improvements on one batch.',impact]);
  }
  if(selected('land')&&acres.saved>0)out.rows.push(['Review fields without active cycles',rounded(acres.active)+' of '+rounded(acres.saved)+' saved acres have an active cycle.',
    'Confirm available land, rotation, water and machinery capacity before budgeting expansion.','A field without an active cycle may be fallow or reserved. An acreage scenario needs marginal costs and yield.']);
  const low=stock.filter(item=>item.stock<=item.minimumStock);
  if(selected('inventory')&&low.length)out.rows.push(['Review inventory reorder points',low.slice(0,3).map(item=>item.name+' ('+item.stock+' '+item.unit+')').join(', '),
    'Validate counts and compare reorder lead times with the activity schedule.','Reordering can tie up cash. Review usage and supplier lead times first.']);
  if(selected('budget')&&(budgets.length||loans.length)) {
    const disbursed=budgets.reduce((sum,item)=>sum+item.disbursed,0),used=budgets.reduce((sum,item)=>sum+item.utilized,0);
    const overdue=loans.reduce((sum,item)=>sum+item.overdue,0);
    out.rows.push(['Review budget use and repayments',pkr(used)+' utilized / '+pkr(disbursed)+' disbursed · '+pkr(overdue)+' overdue',
      'Reconcile outstanding commitments and confirm dates in the loan schedule before approving new spend.','Budget and loan balances are current. Loan principal and interest are separate from operating profit.']);
  }
  if(focus==='plan')out.rows.push(['Six-month execution plan','Use the verified opportunities above as the starting point.',
    'Months 1–2: verify baseline and quotes. Months 3–4: pilot the first action and track cost and yield. Months 5–6: compare by crop and scale the action with evidence.',
    'Compare like periods and account for changes in prices, weather and crop mix.']);
  out.footnote=[rows.length?'Recorded operating profit: '+pkr(b.revenue-b.expenses)+'.':'No operating ledger entries match this scope.',
    b.unpriced?'Some entries have no price and are excluded from recorded amounts.':'',
    focus==='growth'?'Growth potential depends on additional evidence such as market quotes, capacity and costs. A historical result alone cannot rank future growth.':''].filter(Boolean).join(' ');
  out.points=expensePoints;
  out.unit='PKR';
  return out;
}
