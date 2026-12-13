
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {project,equipmentCosts,breakEven} from '../dist/copilot/scenario.js';
import {makeBaseline,scenarioReport,businessReport} from '../dist/copilot/business-analysis.js';
import {resolvePlan} from '../dist/copilot/grounding-plan.js';

const entries=[
  {direction:'income',category:'Produce sales',amount:10000,bucket:'operating',crop:'Wheat'},
  {direction:'expense',category:'Inventory consumption',inventoryKind:'fertilizer',amount:2000,bucket:'operating',crop:'Wheat'},
  {direction:'expense',category:'Fuel',amount:600,bucket:'operating',crop:'Wheat'},
  {direction:'expense',category:'Transport',amount:1400,bucket:'operating'},
];
const harvests=[{crop:'Wheat',date:'2026-01-01',kg:200,lossKg:20,sales:[{date:'2026-01-02',kg:100,amount:10000}]}];
const base=makeBaseline(entries,harvests,{});
const cases=[
  [{kind:'revenue_target',percent:20},12000,4000],
  [{kind:'fertilizer',percent:15},10000,4300],
  [{kind:'fuel',percent:-50},10000,3700],
  [{kind:'profit_target',percent:20},11200,4000],
  [{kind:'selling_price',pricePerUnit:120},12000,4000],
  [{kind:'production',percent:10},11000,4000],
  [{kind:'production',saleQuantityKg:80},8000,4000],
  [{kind:'operating_cost',percent:-25},10000,3000],
  [{kind:'acreage',addedAcres:2,yieldKgPerAcre:40,costPerAcre:200},18000,4400],
  [{kind:'harvest_loss',percent:50},11000,4000],
];
test('scenario deltas, assumptions and figures originate from known ledger values',()=>{
  for(const [scenario,revenue,expenses] of cases) {
    const value=project(base,scenario);
    assert.equal(value.ok,true,JSON.stringify(scenario));
    assert.deepEqual([value.revenue,value.expenses],[revenue,expenses]);
  }
  const graph=scenarioReport(cases[0][0],base,'profit');
  assert.deepEqual(graph.points.map(point=>point.value),[6000,8000]);
  assert.equal(project(base,{kind:'fuel',percent:-120}).ok,false);
  assert.equal(project({...base,fuel:null},{kind:'fuel',percent:10}).ok,false);
  assert.equal(project({...base,unpriced:true},cases[0][0]).ok,false);
  assert.equal(project({...base,revenue:4000},{kind:'profit_target',percent:10}).ok,false);
  assert.equal(breakEven({kind:'break_even',fixedCosts:1000,pricePerUnit:120,variableCostPerUnit:80}).units,25);
  assert.ok(breakEven({kind:'break_even',fixedCosts:1000,pricePerUnit:80,variableCostPerUnit:80}).message);
  const machinery=equipmentCosts({kind:'equipment',purchasePrice:10000,annualOwnershipCost:1000,rentPerHour:30,annualHours:200,years:3});
  assert.deepEqual([machinery.buy,machinery.rent,machinery.payback],[13000,18000,2]);
  assert.ok(equipmentCosts({kind:'equipment',purchasePrice:10000}).message);
  assert.equal(equipmentCosts({kind:'equipment',purchasePrice:10000,annualOwnershipCost:6000,rentPerHour:30,annualHours:200,years:3}).payback,null);
});
test('recorded crop profitability and business recommendations disclose scope and missing data',()=>{
  const crop=businessReport(entries,harvests,[],[],[],{saved:0,active:0},{businessFocus:'crop'},'en');
  assert.deepEqual(crop.rows[0].slice(1),['PKR 10,000.00','PKR 2,600.00','PKR 7,400.00']);
  assert.match(crop.footnote,/PKR 1,400.00/);
  const plan=businessReport(entries,harvests,[],[],[],{saved:12,active:5},{businessFocus:'plan'},'en');
  assert.ok(plan.rows.some(row=>String(row[0]).includes('Six-month')));
});
test('requested prompts, contextual graph and validated model inputs',()=>{
  const farms=[{id:'one',name:'Rathore Farm',role:'owner'},{id:'two',name:'Bilal Farm',role:'owner'},{id:'three',name:'Other Farm',role:'manager'}];
  const resolve=(text,reported={},last)=>resolvePlan(text,reported,farms,'one',last);
  const first=resolve("How can I increase Rathore Farm's revenue by 20%?");
  assert.equal(first.kind,'report');
  assert.equal(first.intent.scenario.kind,'revenue_target');
  const last={intent:first.intent,permission:'owner',farmIds:['one']};
  const graph=resolve('Show me a graph comparing current and projected profit',{},last);
  assert.equal(graph.intent.scenario.percent,20);
  assert.equal(graph.intent.chart,'bar');
  assert.equal(graph.intent.metric,'profit');
  assert.equal(resolve('What if my fertilizer expenses increase by 15%?').intent.scenario.kind,'fertilizer');
  assert.equal(resolve('Which of my farms has the greatest growth potential?').farms.length,2);
  assert.equal(resolve('Should I buy or rent a tractor?').intent.equipment,'tractor');
  assert.equal(resolve('How can I reduce my operating costs?').intent.businessFocus,'costs');
  assert.equal(resolve('Create a six-month profitability improvement strategy.').intent.businessFocus,'plan');
  assert.equal(resolve('Bilal farm ka profit 20 percent kaisay barha sakta hun?').intent.scenario.kind,'profit_target');
  assert.equal(resolve('Increase Other Farm revenue by 20%').kind,'denied');
  const quote=resolve('Should I buy or rent a tractor? Purchase price 20 lakh.',{scenario:{kind:'equipment',purchasePrice:2000000,rentPerHour:7000}});
  assert.equal(quote.intent.scenario.purchasePrice,2000000);
  assert.equal(quote.intent.scenario.rentPerHour,undefined);
});
