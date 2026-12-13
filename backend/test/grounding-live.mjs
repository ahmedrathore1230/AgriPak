
import assert from 'node:assert/strict';
import {createDataSource} from '../dist/database/data-source.js';
import {FarmAccess} from '../dist/farms/farm-access.js';
import {PlanningService} from '../dist/farms/planning.service.js';
import {ResourcesService} from '../dist/farms/resources.service.js';
import {RequestsService} from '../dist/farms/requests.service.js';
import {ProductionFinanceService} from '../dist/farms/production-finance.service.js';
import {WeatherService} from '../dist/farms/weather.service.js';
import {WeatherCache} from '../dist/farms/weather-cache.js';
import {ReadTools} from '../dist/copilot/read-tools.js';
import {GeminiProvider} from '../dist/copilot/gemini-provider.js';
import {resolvePlan,redactFarmNames} from '../dist/copilot/grounding-plan.js';
import {rounded} from '../dist/copilot/scenario.js';

const source=await createDataSource().initialize();
try {
  const db={run:work=>source.transaction(work)},config={get:key=>process.env[key]},access=new FarmAccess();
  const finance=new ProductionFinanceService(db,access);
  const resources=new ResourcesService(db,access);
  const tools=new ReadTools(db,new PlanningService(db,access),resources,new RequestsService(db,access,resources),finance,new WeatherService(db,access,new WeatherCache(),config),access);
  const user={id:process.env.DEMO_OWNER_ID,email:'demo@example.invalid',initialName:'Demo'};
  const farms=await tools.farms(user);
  const provider=new GeminiProvider(config);
  const business=process.argv.includes('--business');
  const recordsOnly=process.argv.includes('--records-only');
  const questions=business?["How can I increase Rathore Farm's revenue by 20%?",'What if my fertilizer expenses increase by 15%?',
    'Which of my farms has the greatest growth potential?','Should I buy or rent a tractor?','How can I reduce my operating costs?',
    'Create a six-month profitability improvement strategy.','Bilal farm ka profit 20 percent kaisay barha sakta hun?']:
    ['How much revenue did Bilal Farm make?',"Give me Rathore Farm's sales report.",'Which of my farms is most profitable?',
    'What is my total outstanding loan balance?','Which equipment is available tomorrow?','Which inventory supplies are running low?',
    'What is the weather at Rathore Farm?','Compare the revenue of Rathore and Bilal farms.','Bilal farm ka total profit kitna hai?'];
  for(const [index,text] of questions.entries()) {
    // Three model invocations cover English entities, comparison and Roman Urdu. Other routes use deterministic fallback tests.
    const live=!recordsOnly&&(business?[0,6]:[0,7,8]).includes(index);
    const scope=live?await provider.classify([{role:'user',content:redactFarmNames(text,farms)}],AbortSignal.timeout(20000)):{intent:{},language:'en'};
    const plan=resolvePlan(text,scope.intent??{},farms,farms.find(farm=>farm.name==='Rathore Farm')?.id??null);
    assert.equal(plan.kind,'report',text);
    if(!recordsOnly&&(index===0||business&&live))assert.equal(await provider.selectTool(plan.intent.tool,AbortSignal.timeout(15000)),plan.intent.tool);
    const result=await tools.run(user,plan.farms,plan.intent,scope.language);
    assert.ok(result.text.length>30);
    if(business&&[0,6].includes(index)) {
      const farm=plan.farms[0];
      const data=await finance.snapshot(user,farm.id,{from:plan.intent.from,to:plan.intent.to});
      const operating=data.rows.filter(row=>row.bucket==='operating');
      const sum=direction=>operating.filter(row=>row.direction===direction).reduce((total,row)=>total+(row.amount??0),0);
      const revenue=sum('income'), expenses=sum('expense');
      const follow=resolvePlan('Show me a graph comparing current and projected profit',{},farms,farm.id,
        {intent:plan.intent,farmIds:[farm.id],permission:plan.permission});
      assert.equal(follow.kind,'report');
      const {chart}=await tools.run(user,follow.farms,follow.intent,'en');
      const expected=index===0?rounded(revenue*1.2)-rounded(expenses):rounded(revenue+(revenue-expenses)*.2)-rounded(expenses);
      assert.deepEqual(chart.points.map(point=>point.value),[rounded(revenue-expenses),rounded(expected)]);
    }
    if(business&&index===3)assert.match(result.text,/Provide purchase price/);
    if(plan.intent.tool==='finance') for(const farm of plan.farms) {
      const data=await finance.snapshot(user,farm.id,{from:plan.intent.from,to:plan.intent.to});
      const revenue=data.rows.filter(row=>row.bucket==='operating'&&row.direction==='income').reduce((sum,row)=>sum+(row.amount??0),0);
      assert.ok(result.text.includes(revenue.toLocaleString('en-PK',{minimumFractionDigits:2,maximumFractionDigits:2})));
    }
    console.log(JSON.stringify({case:index+1,tool:plan.intent.tool,farmCount:plan.farms.length,verified:true}));
  }
  console.log((recordsOnly?'Read-only database tools verified.':'Live classification and read-only database tools verified.')+' No conversation or farm records created.');
} finally {await source.destroy();}
