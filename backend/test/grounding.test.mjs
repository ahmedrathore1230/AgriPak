
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {resolvePlan,redactFarmNames} from '../dist/copilot/grounding-plan.js';
import {relativeDates,validateIntent} from '../dist/copilot/grounding-model.js';
const farms=[{id:'one',name:'Bilal Farm',role:'owner'},{id:'two',name:'Rathore Farm',role:'owner'},{id:'three',name:'Other farm',role:'worker'}];
test('report entity resolution, scope and contextual periods',()=>{
  const result=resolvePlan('How much revenue did Bilal Farm make?',{},farms,'two');
  assert.equal(result.kind,'report');
  assert.equal(result.farms[0].id,'one');
  assert.equal(result.intent.metric,'revenue');
  assert.equal(resolvePlan('Other farm sales report',{},farms,'two').kind,'denied');
  assert.equal(resolvePlan('Unknown farm sales report',{tool:'sales',farms:['Unknown farm']},farms,'one').kind,'denied');
  const comparison=resolvePlan('Compare revenue of Rathore and Bilal farms',{},farms,'one');
  assert.equal(comparison.farms.length,2);
  const previous={intent:result.intent,farmIds:['one'],permission:'owner'};
  const last=resolvePlan('What about last month?',{},farms,'two',previous);
  assert.equal(last.farms[0].id,'one');
  assert.equal(last.intent.from,relativeDates('last month').from);
  assert.equal(resolvePlan('Show me a graph',{},farms,'two',previous).intent.chart,'bar');
  assert.equal(resolvePlan('Which farm is most profitable?',{},farms,'one').farms.length,2);
  assert.equal(redactFarmNames('Bilal Farm revenue',farms),'farm_ref_1 revenue');
  assert.equal(validateIntent({tool:'DROP TABLE',from:'2026-02-31'}).tool,undefined);
});
