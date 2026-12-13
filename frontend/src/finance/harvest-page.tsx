
import { useState } from 'react';
import { canManage } from '../farms/records';
import type { Farm } from '../farms/records';
import { farmUrl, localDateKey, usePlanning } from '../planning/planning-data';
import type { CropPlan } from '../planning/planning-data';
import { optionList, Options, PlanningFarm, PlanningFeedback, RecordEditor } from '../planning/planning-ui';
import { Badge, Button, EmptyState, Field, Modal, PageHeading } from '../ui/workspace-ui';
import { pkr } from '../resources/resource-data';
import './finance.css';

export const value = (data:FormData,key:string)=>String(data.get(key) ?? '').trim();
export const optional = (data:FormData,key:string)=>value(data,key) || undefined;
export const today = ()=>localDateKey(new Date());
export const paid = {paid:'Paid',unpaid:'Unpaid'};
const units = {kg:'kg',tonne:'Tonne',maund:'Pakistani maund (40 kg)'};
const factor = {kg:1,tonne:1000,maund:40};
const number = (amount:number)=>amount.toLocaleString(undefined,{maximumFractionDigits:2});
type Unit = keyof typeof units;
type Harvest = {id:string;code:string;cycleId:string;field:string;crop:string;date:string;unit:Unit;kg:number;lossKg:number;
  acres:number;yield:number;sold:number;quality?:string;storage?:string;notes?:string;
  sales?: {id:string;buyer:string;date:string;kg:number;unit:Unit;price:number;amount:number;payment:keyof typeof paid}[]};
type Editor = Harvest | 'new';

export default function HarvestPage() {
  return <PlanningFarm title="Harvest & Production">{farm=><FarmHarvest key={farm.id} farm={farm}/>}</PlanningFarm>;
}
function FarmHarvest({farm}:{farm:Farm}) {
  const path = farmUrl(farm.id,'harvests');
  const harvest = usePlanning<Harvest[]>(path);
  const plan = usePlanning<CropPlan>(farmUrl(farm.id,'crops'));
  const [search,setSearch] = useState('');
  const [cycleId,setCycleId] = useState('');
  const [editor,setEditor] = useState<Editor>();
  const [details,setDetails] = useState<Harvest>();
  const [selling,setSelling] = useState<Harvest>();
  const cycles = plan.data?.cycles ?? [];
  const results = (harvest.data ?? []).filter(item=>(!cycleId || item.cycleId===cycleId) &&
    [item.code,item.crop,item.field,item.storage].some(term=>term?.toLowerCase().includes(search.trim().toLowerCase())));
  function saved() { setEditor(undefined);setSelling(undefined);harvest.reload(); }
  return <>
    <div className="record-header"><PageHeading section={farm.name} title="Harvest & Production">Track yield, losses and produce sales.</PageHeading>
      {(canManage(farm.role)||farm.role==='supervisor') && <Button className="ws-primary" disabled={!cycles.length} onClick={()=>setEditor('new')}>Record harvest</Button>}</div>
    {plan.error && <PlanningFeedback label="Crop cycles" error={plan.error} retry={plan.reload}/>}
    {plan.data && !cycles.length && <p className="planner-note">Add a crop cycle before recording harvests.</p>}
    <div className="finance-filters"><Field label="Search harvests" type="search" value={search} onChange={event=>setSearch(event.target.value)}/>
      <Options label="Crop cycle" name="cycle" optional value={cycleId} onChange={setCycleId}
        options={cycles.map(item=>({id:item.id,label:item.cropName + ' · ' + item.fieldName + ' · ' + item.seasonName}))}/></div>
    {!harvest.data ? <PlanningFeedback label="Loading harvests" error={harvest.error} retry={harvest.reload}/>
      : results.length ? <div className="finance-grid">{results.map(item=><article className="ws-card finance-card" key={item.id}>
        <div className="ws-card-heading"><span>{item.code}</span><Badge>{item.date}</Badge></div>
        <h2>{item.crop} · {item.field}</h2><p>{number(item.kg)} kg harvested · {number(item.yield)} kg/acre net yield</p>
        <p>{number(item.kg-item.lossKg-item.sold)} kg available for sale</p>
        <div className="record-actions"><Button onClick={()=>setDetails(item)}>Details</Button>
          {canManage(farm.role) && item.sold===0 && <Button onClick={()=>setEditor(item)}>Edit</Button>}
          {['owner','accountant'].includes(farm.role) && item.kg>item.lossKg+item.sold && <Button onClick={()=>setSelling(item)}>Record sale</Button>}</div>
      </article>)}</div> : <EmptyState title="No matching harvests">Saved harvest records appear here.</EmptyState>}
    {editor && <RecordEditor title={editor==='new'?'Record harvest':'Edit harvest'} path={path} id={editor==='new'?undefined:editor.id}
      onSaved={saved} onClose={()=>setEditor(undefined)} payload={data=>({cycleId:value(data,'cycleId'),date:value(data,'date'),unit:value(data,'unit'),
        quantity:Number(value(data,'quantity')),loss:Number(value(data,'loss')),quality:optional(data,'quality'),storage:optional(data,'storage'),notes:optional(data,'notes')})}>
      <Options label="Crop cycle" name="cycleId" value={editor==='new'?undefined:editor.cycleId}
        options={cycles.filter(item=>item.stage!=='cancelled').map(item=>({id:item.id,label:item.cropName+' · '+item.fieldName+' · '+item.seasonName}))}/>
      <div className="resource-form-grid">
        <Field label="Harvest date" name="date" type="date" max={today()} required defaultValue={editor==='new'?today():editor.date}/>
        <Options label="Production unit" name="unit" options={optionList(units)} value={editor==='new'?'kg':editor.unit}/>
        <Field label="Production quantity" name="quantity" type="number" step=".0001" min=".0001" required defaultValue={editor==='new'?undefined:editor.kg/factor[editor.unit]}/>
        <Field label="Production losses (same unit)" name="loss" type="number" step=".0001" min="0" defaultValue={editor==='new'?0:editor.lossKg/factor[editor.unit]}/>
        <Field label="Crop quality" name="quality" maxLength={100} defaultValue={editor==='new'?undefined:editor.quality}/>
        <Field label="Storage location" name="storage" maxLength={160} defaultValue={editor==='new'?undefined:editor.storage}/>
      </div>
      <label className="ws-field">Notes<textarea name="notes" rows={3} maxLength={1000} defaultValue={editor==='new'?undefined:editor.notes}/></label>
    </RecordEditor>}
    {selling && <SaleEditor item={selling} path={path} close={()=>setSelling(undefined)} saved={saved}/>}
    {details && <Modal title={details.crop + ' · ' + details.code} open onClose={()=>setDetails(undefined)}><div className="record-dialog">
      <p>{details.field} · {number(details.acres)} acres · {number(details.yield)} kg/acre net yield</p>
      <p>Production {number(details.kg/factor[details.unit])} {details.unit} · Loss {number(details.lossKg)} kg</p>
      <p>{details.quality || 'Quality unrecorded'} · {details.storage || 'Storage unrecorded'}</p>{details.notes && <p>{details.notes}</p>}
      {details.sales && <><h3>Produce sales</h3>{details.sales.length ? <ul className="request-lines">{details.sales.map(sale=><li key={sale.id}>
        <strong>{sale.buyer}</strong><span>{sale.date} · {number(sale.kg/factor[sale.unit])} {sale.unit} at {pkr(sale.price)} per {sale.unit} · {pkr(sale.amount)} · {paid[sale.payment]}</span>
      </li>)}</ul> : <p>No sales recorded.</p>}</>}
    </div></Modal>}
  </>;
}

function SaleEditor({item,path,close,saved}:{item:Harvest;path:string;close:()=>void;saved:()=>void}) {
  const [operationId] = useState(()=>crypto.randomUUID());
  return <RecordEditor title={'Record sale · '+item.code} path={path+'/'+item.id+'/sales'} onClose={close} onSaved={saved}
    payload={data=>({operationId,buyer:value(data,'buyer'),date:value(data,'date'),quantity:Number(value(data,'quantity')),
      price:Number(value(data,'price')),unit:value(data,'unit'),payment:value(data,'payment')})}>
    <p>{number(item.kg-item.lossKg-item.sold)} kg available</p>
    <Field label="Buyer" name="buyer" maxLength={160} required/>
    <div className="resource-form-grid">
      <Field label="Sale date" name="date" type="date" min={item.date} max={today()} defaultValue={today()} required/>
      <Options label="Sale unit" name="unit" options={optionList(units)} value={item.unit}/>
      <Field label="Quantity sold" name="quantity" type="number" min=".0001" step=".0001" required/>
      <Field label="PKR per sale unit" name="price" type="number" min=".0001" step=".0001" required/>
    </div><Options label="Payment status" name="payment" value="unpaid" options={optionList(paid)}/>
  </RecordEditor>;
}
