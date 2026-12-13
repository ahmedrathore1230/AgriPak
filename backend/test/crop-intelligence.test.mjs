
import assert from 'node:assert/strict';
import {test} from 'node:test';
import sharp from 'sharp';
import {parseAssessment,sanitizeImages} from '../dist/copilot/crop-images.js';
import {estimateYield} from '../dist/copilot/yield-model.js';
import {resolvePlan} from '../dist/copilot/grounding-plan.js';

test('image decode strips metadata and rejects spoofed content, wrong MIME and oversized bytes',async ()=>{
 const jpeg=await sharp({create:{width:50,height:50,channels:3,background:'#477a46'}})
   .withExif({IFD0:{Copyright:'Metadata test'}}).jpeg().toBuffer();
 const [output]=await sanitizeImages([{buffer:jpeg,mimetype:'image/jpeg',size:jpeg.length}]);
 assert.equal((await sharp(output).metadata()).exif,undefined);
 for(const file of [{buffer:Buffer.from('<svg/>'),mimetype:'image/jpeg',size:6},
   {buffer:jpeg,mimetype:'image/png',size:jpeg.length},{buffer:Buffer.alloc(4*1024*1024+1),mimetype:'image/jpeg',size:4*1024*1024+1}]) {
   await assert.rejects(sanitizeImages([file]),error=>error.getStatus()===400);
 }
});
const valid={status:'healthy',severity:'unknown',crop:'Wheat',condition:'No visible symptoms',expert:false,
 symptoms:[],alternatives:[],environment:[],inspection:[],prevention:[],limitations:[]};
test('model output distinguishes healthy, inconclusive and non-crop images and removes numerical dosage',()=>{
 assert.equal(parseAssessment(valid).severity,'none_visible');
 const uncertain=parseAssessment({...valid,status:'inconclusive',inspection:['Apply 12 ml per litre.'],confidence:99});
 assert.equal(uncertain.expert,true);
 assert.ok(!JSON.stringify(uncertain).includes('12 ml'));
 assert.ok(!('confidence' in uncertain));
 assert.throws(()=>parseAssessment({...valid,status:'non_crop'}),error=>error.getStatus()===400);
 assert.throws(()=>parseAssessment({...valid,symptoms:'not an array'}),error=>error.getStatus()===503);
});
test('median of aggregated net harvests, historical bounds, units, and gross revenue',()=>{
 const target={id:'current',fieldId:'field',crop:'Wheat',acres:2};
 const batch=(cycleId,kg,lossKg=0)=>({cycleId,fieldId:'field',crop:'Wheat',date:'2026-05-15',kg,lossKg,acres:2});
 const history=[{...batch('one',1300,100),sales:[{date:'2026-05-20',kg:100,amount:4000}]},
   batch('two',1000),batch('two',400),batch('three',1800,200),batch('current',9000)];
 const eligible=new Set(['one','two','three','current']);
 const report=estimateYield(history,target,{changePercent:15},eligible,new Set());
 assert.equal(report.sampleCount,3);
 assert.deepEqual(report.baseline,{label:'Baseline',yieldKgPerAcre:700,productionKg:1400,grossRevenue:56000});
 assert.deepEqual(report.range.map(item=>item.productionKg),[1200,1600]);
 assert.equal(report.alternative.productionKg,1610);
 assert.equal(estimateYield(history.slice(0,1),target,{},eligible,new Set()).status,'insufficient');
 const manual=estimateYield([],target,{baseline:20,baselineUnit:'maund',price:2000,priceUnit:'maund',cultivatedAcres:1.5},eligible,new Set());
 assert.equal(manual.baseline.productionKg,1200);
 assert.equal(manual.baseline.grossRevenue,60000);
 assert.equal(manual.range.length,0);
 assert.throws(()=>estimateYield([],target,{baseline:1,cultivatedAcres:4},eligible,new Set()),/Cultivated acres/);
});
test('natural yield intent and revenue follow-up retain authorized scope',()=>{
 const farms=[{id:'bilal',name:'Bilal Farm',role:'owner'},{id:'rathore',name:'Rathore Farm',role:'manager'}];
 const plan=resolvePlan('Predict the next wheat harvest for Bilal Farm',{tool:'yield',crop:'wheat'},farms,'rathore');
 assert.equal(plan.intent.tool,'yield');
 assert.equal(plan.farms[0].id,'bilal');
 const follow=resolvePlan('What revenue could I generate from the predicted harvest?',{},farms,'rathore',
   {intent:plan.intent,farmIds:['bilal'],permission:'read'});
 assert.equal(follow.intent.tool,'yield');
 assert.equal(follow.farms[0].id,'bilal');
 const roman=resolvePlan('Mere gandum ki fasal ki production kitni ho sakti hai?',{tool:'yield',crop:'Wheat'},farms,'rathore');
 assert.equal(roman.intent.tool,'yield');
 assert.equal(resolvePlan('Predict the wheat harvest for Other Farm',{tool:'yield',farms:['Other Farm']},farms,'rathore').kind,'denied');
});
