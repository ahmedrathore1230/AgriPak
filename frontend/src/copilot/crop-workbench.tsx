
import {useState} from 'react';
import type {FormEvent} from 'react';
import {useOutletContext} from 'react-router';
import {accountApi} from '../auth/supabase';
import {canManage,recordError} from '../farms/records';
import type {Workspace} from '../pages/workspace';
import {usePlanning} from '../planning/planning-data';
import {Options,PlanningFeedback} from '../planning/planning-ui';
import {Badge,Button,Field} from '../ui/workspace-ui';
import {dropCropImages,ImagePreviews,ImageSelect,mergeImages} from './crop-attachments';
import Chart from './grounded-chart';
import './crop-workbench.css';

type Mode='disease'|'yield';
type FieldOption={id:string;name:string;acres:number};
type Cycle={id:string;fieldId:string;cropName:string;seasonName:string;variety?:string};
type Weather={temperature?:number|null;humidity?:number|null;rain?:number|null;day:string;stale:boolean};
type Assessment={status:string;severity:string;crop:string;condition:string;expert:boolean;
  symptoms:string[];alternatives:string[];environment:string[];inspection:string[];prevention:string[];limitations:string[]};
type Disease={model:string;assessment:Assessment;weather?:Weather;field?:string;crop?:string};
type Estimate={label:string;yieldKgPerAcre:number;productionKg:number;grossRevenue:number|null};
type YieldResult={status:'insufficient';message:string;sampleCount:number}|{
  status:'estimated';sampleCount:number;scope:string;model:string;cultivatedAcres:number;baseline:Estimate;range:Estimate[];alternative:Estimate|null;
  method:string;assumptions:string[];risks:string[];recommendations:string[];pricePerKg:number|null;priceSource:string;
  field:FieldOption;cycle:Cycle;historical:{date:string;productionKg:number;yieldKgPerAcre:number;lossesKg:number;recordedRevenue:number|null}[];
  weather?:Weather;completeness:Record<string,boolean|number>;
  activity:{irrigation:{kind:string;status:string;count:number}[];consumption:{name:string;quantity:number;unit:string}[]};
};
type Result=Disease|YieldResult;
type History={id:string;createdAt:string;model:string;result:Result};
const title={disease:'Disease Analysis',yield:'Yield Prediction'};
const units=[{id:'kg',label:'Kilograms'},{id:'tonne',label:'Tonnes'},{id:'maund',label:'Pakistani maunds (40 kg)'}];
const number=(value:number)=>value.toLocaleString(undefined,{maximumFractionDigits:2});
const shown=(value:number|null|undefined,unit:string)=>value==null?'Unavailable':number(value)+' '+unit;
const option=(item:{id:string;name:string})=>({id:item.id,label:item.name});

export default function CropWorkbench({mode}:{mode:Mode}) {
  const {farms,selected}=useOutletContext<Workspace>();
  const [farmId,setFarmId]=useState(selected?.id??'');
  const farm=farms?.find(item=>item.id===farmId);
  return <section className="crop-workbench">
    <header><h1>{title[mode]}</h1><p>{mode==='disease'?'Assess visible crop symptoms and save the result with field context.':
      'Estimate net production from comparable harvests and a saved field’s acreage.'}</p></header>
    <Options label="Analysis farm" name="analysisFarm" options={(farms??[]).map(option)} value={farmId} onChange={setFarmId}/>
    {farm?<CropForm key={farm.id+mode} farmId={farm.id} manage={canManage(farm.role)||farm.role==='supervisor'} mode={mode}/>:<p>Select an authorized farm to continue.</p>}
  </section>;
}

function CropForm({farmId,manage,mode}:{farmId:string;manage:boolean;mode:Mode}) {
  const path='/copilot/crop/'+farmId;
  const catalog=usePlanning<{fields:FieldOption[];cycles:Cycle[]}>(path+'/options');
  const history=usePlanning<History[]>(path+'/'+mode);
  const [fieldId,setField]=useState('');
  const [cycleId,setCycle]=useState('');
  const [images,setImages]=useState<File[]>([]);
  const [result,setResult]=useState<Result>();
  const [pending,setPending]=useState(false);
  const [error,setError]=useState('');
  function add(files:File[]) {
    try {setImages(mergeImages(images,files));setError('');}
    catch(failure){setError(failure instanceof Error?failure.message:'Image selection failed.');}
  }
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(pending)return;
    const data=new FormData(event.currentTarget);
    setPending(true);setError('');setResult(undefined);
    try {
      if(mode==='disease'){
        for(const [key,value] of Array.from(data.entries()))if(value==='')data.delete(key);
        images.forEach(image=>data.append('images',image));
        const {data:reply}=await accountApi.post<Disease>(path+'/disease',data,{timeout:45000});
        setResult(reply);setImages([]);
      } else {
        const input:Record<string,string|number>={fieldId,cycleId};
        for(const key of ['from','to','baselineUnit','priceUnit'])if(data.get(key))input[key]=String(data.get(key));
        for(const key of ['baseline','price','changePercent','cultivatedAcres'])if(data.get(key)!==null&&data.get(key)!=='')input[key]=Number(data.get(key));
        const {data:reply}=await accountApi.post<YieldResult>(path+'/yield',input,{timeout:45000});
        setResult(reply);
      }
      history.reload();
    } catch(failure){setError(recordError(failure));}
    finally{setPending(false);}
  }
  const cycles=catalog.data?.cycles.filter(item=>item.fieldId===fieldId)??[];
  return <div className="crop-grid">
    <section className="crop-panel" aria-label="Analysis inputs">
      {!manage?<p>Farm owners and managers can save new analyses. Available history is shown below.</p>:
        !catalog.data?<PlanningFeedback label="Loading farm fields" error={catalog.error} retry={catalog.reload}/>:
        <form onSubmit={submit} className="crop-form">
          <Options label="Field" name="fieldId" options={catalog.data.fields.map(option)} value={fieldId}
            onChange={id=>{setField(id);setCycle('');setResult(undefined);}}/>
          <Options label="Crop cycle" name="cycleId" optional={mode==='disease'} value={cycleId} onChange={setCycle}
            options={cycles.map(cycle=>({id:cycle.id,label:[cycle.cropName,cycle.variety,cycle.seasonName].filter(Boolean).join(' · ')}))}/>
          {mode==='disease'?<>
            <div className="crop-drop" onDragOver={event=>{if(event.dataTransfer.types.includes('Files'))event.preventDefault();}}
              onDrop={event=>dropCropImages(event,add,pending)}>
              <ImageSelect add={add} disabled={pending}/><p>Drop up to three JPEG, PNG or WebP photos here. Use non-confidential photos only. Gemini receives the image for assessment.</p>
              <ImagePreviews files={images} onChange={setImages} disabled={pending}/>
            </div>
            <label className="ws-field">Symptoms or question<textarea name="symptoms" maxLength={1200} rows={3}/></label>
            <div className="crop-pair"><Field label="Symptom duration (days)" name="durationDays" type="number" min="0" max="365"/>
              <Field label="Affected area (%)" name="affectedPercent" type="number" min="0" max="100" step=".01"/></div>
          </>:<>
            <div className="crop-pair"><Field label="Earliest harvest date" name="from" type="date"/><Field label="Latest harvest date" name="to" type="date"/></div>
            <p>Provide an explicit yield baseline when comparable harvest records are limited.</p>
            <div className="crop-pair"><Field label="Assumed yield per acre" name="baseline" type="number" min=".0001" max="100000" step=".0001"/>
              <Options label="Yield unit" name="baselineUnit" value="kg" options={units}/></div>
            <div className="crop-pair"><Field label="Assumed selling price (PKR)" name="price" type="number" min="0" max="100000000" step=".01"/>
              <Options label="Price per unit" name="priceUnit" value="kg" options={units}/></div>
            <Field label="Optional yield change (%)" name="changePercent" type="number" min="-100" max="500" step=".01"/>
            <Field label="Cultivated acres (optional)" name="cultivatedAcres" type="number" min=".0001" step=".0001"/>
          </>}
          <Button className="copilot-primary" type="submit" disabled={pending||!fieldId||(mode==='disease'?!images.length:!cycleId)}>
            {pending?'Working…':mode==='disease'?'Analyze Crop':'Generate Prediction'}</Button>
        </form>}
      {error&&<p role="alert">{error}</p>}
    </section>
    <div className="crop-results">
      {pending?<p role="status">Preparing the assessment…</p>:result?<ResultView result={result}/>:<div className="crop-panel"><p>Results will appear here after you run an analysis.</p></div>}
      <section className="crop-panel"><h2>Saved history</h2>
        {!history.data?<PlanningFeedback label="Loading saved results" error={history.error} retry={history.reload}/>:
          history.data.length?<ul className="crop-history">{history.data.map(item=><li key={item.id}><Button onClick={()=>setResult(item.result)}>
            {new Date(item.createdAt).toLocaleString()} · {item.model}</Button></li>)}</ul>:<p>No saved results for this farm.</p>}
      </section>
    </div>
  </div>;
}
function WeatherCard({weather}:{weather?:Weather}) {
  return <section><h3>Weather context</h3><p>{weather?
    [shown(weather.temperature,'°C'),shown(weather.humidity,'% RH'),shown(weather.rain,'mm rain'),weather.day.replace('T',' '),weather.stale?'Stale forecast':''].filter(Boolean).join(' · '):
    'Field weather is unavailable.'}</p></section>;
}
function ResultView({result}:{result:Result}) {
  if('assessment' in result) {
    const assessment=result.assessment;
    const sections:[string,string[]][]=[['Visible symptoms',assessment.symptoms],['Alternative explanations',assessment.alternatives],
      ['Environmental factors',assessment.environment],['Inspection and management',assessment.inspection],
      ['Prevention',assessment.prevention],['Uncertainty and limitations',assessment.limitations]];
    return <article className="crop-panel crop-result"><h2>Crop photo assessment</h2>
      <div className="record-actions"><Badge>{assessment.status.replaceAll('_',' ')}</Badge><Badge>{assessment.severity.replaceAll('_',' ')}</Badge></div>
      <p><strong>{assessment.crop||'Crop identification unavailable'}</strong> · {assessment.condition||'Cause uncertain'}</p>
      <p>{[result.field,result.crop,result.model].filter(Boolean).join(' · ')}</p>
      <div className="crop-section-grid">{sections.filter(([,items])=>items.length>0).map(([heading,items])=><section key={heading}>
        <h3>{heading}</h3><ul>{items.map((item,index)=><li key={index}>{item}</li>)}</ul>
      </section>)}</div>
      <WeatherCard weather={result.weather}/>
      {assessment.expert&&<p>Ask a crop adviser to inspect the affected plants in the field.</p>}
    </article>;
  }
  if(result.status==='insufficient')return <article className="crop-panel"><Badge>More information needed</Badge>
    <h2>Yield prediction unavailable</h2><p>{result.message}</p><p>Comparable saved cycles · {result.sampleCount}</p></article>;
  const scenarios=[...result.range.slice(0,1),result.baseline,...result.range.slice(1),...(result.alternative?[result.alternative]:[])];
  const yieldData=result.historical.map(item=>({name:item.date,value:item.yieldKgPerAcre}));
  const productionData=result.historical.map(item=>({name:item.date,value:item.productionKg}));
  const revenueData=result.historical.flatMap(item=>item.recordedRevenue===null?[]:[{name:item.date,value:item.recordedRevenue}]);
  return <article className="crop-panel crop-result"><Badge>Projection</Badge><h2>{result.cycle.cropName} · {result.field.name}</h2>
    <p>{number(result.cultivatedAcres)} cultivated acres · {result.cycle.seasonName} · {result.cycle.variety||'Variety unavailable'}</p>
    <p>{result.method}. {result.sampleCount} comparable cycles ({result.scope}).</p>
    <div className="crop-table"><table><thead><tr><th>Scenario</th><th>Production</th><th>Yield</th><th>Gross sales</th></tr></thead>
      <tbody>{scenarios.map(item=><tr key={item.label}><td>{item.label}</td><td>{shown(item.productionKg,'kg')}<small>{shown(item.productionKg/1000,'t')} · {shown(item.productionKg/40,'maunds')}</small></td>
        <td>{shown(item.yieldKgPerAcre,'kg/acre')}</td><td>{shown(item.grossRevenue,'PKR')}</td></tr>)}</tbody></table></div>
    <p>Price · {shown(result.pricePerKg,'PKR/kg')} · {result.priceSource}</p>
    <div className="crop-section-grid">
      <Chart chart={{type:'bar',title:'Observed and estimated production',unit:'kg',points:[...productionData,
        ...scenarios.map(item=>({name:item.label,value:item.productionKg}))]}}/>
      <Chart chart={{type:'bar',title:'Yield per acre',unit:'kg/acre',points:[...yieldData,...scenarios.map(item=>({name:item.label,value:item.yieldKgPerAcre}))]}}/>
      {result.baseline.grossRevenue!==null&&<Chart chart={{type:'bar',title:'Recorded and potential gross sales',unit:'PKR',
        points:[...revenueData,{name:'Projected',value:result.baseline.grossRevenue}]}}/>}
    </div>
    <section><h3>Production records and risks</h3><p>Data coverage · {result.sampleCount} harvest cycles · Price {result.completeness.price?'available':'unavailable'} ·
      Weather {result.completeness.weather?'available':'unavailable'} · Activity {result.completeness.activities?'recorded':'unavailable'} · Inventory {result.completeness.inventory?'recorded':'unavailable'}</p><ul>
      {result.historical.map((item,index)=><li key={index}>{item.date} · {shown(item.lossesKg,'kg recorded loss')}</li>)}
      {result.risks.map(item=><li key={item}>{item}</li>)}
      {result.activity.irrigation.map(item=><li key={item.kind+item.status}>{item.kind} · {item.status} · {item.count}</li>)}
      {result.activity.consumption.map(item=><li key={item.name+item.unit}>{item.name} · {shown(item.quantity,item.unit)}</li>)}</ul></section>
    <WeatherCard weather={result.weather}/>
    <section><h3>Assumptions and recommendations</h3><ul>{[...result.assumptions,...result.recommendations].map(item=><li key={item}>{item}</li>)}</ul></section>
  </article>;
}
