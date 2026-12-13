
import { useState } from 'react';
import { ClipboardList, Plus } from 'lucide-react';
import { canManage, useFarmFields } from '../farms/records';
import type { Farm } from '../farms/records';
import { activityKinds, farmUrl, localDateKey, scheduleTime, usePlanning } from '../planning/planning-data';
import type { Activity } from '../planning/planning-data';
import { optionList, Options, PlanningFarm, PlanningFeedback, RecordEditor } from '../planning/planning-ui';
import { Badge, Button, EmptyState, Field, Modal, PageHeading, Toast } from '../ui/workspace-ui';
import { categories, pkr } from './resource-data';
import './resources.css';

type Kind = 'equipment'|'supplies';
type Choice = {id?:string;name:string;category:string;unit:string;price:number|null};
type Catalog = Record<Kind,Choice[]>;
type Status = 'draft'|'pending'|'approved'|'rejected'|'partial'|'fulfilled'|'cancelled';
type Action = 'submit'|'approve'|'reject'|'cancel'|'revise';
type Line = {id:string;kind:Kind;category:string;name:string;itemId?:string;unit:string;quantity:number;
  rentalDays:number|null;unitEstimate:number|null;lineTotal:number|null;fulfilled:number;actualCost:number;estimateSource:string};
type Request = {id:string;code:string;title:string;farmName:string;requestedOn:string;startsAt:string;endsAt:string;
  priority:string;description:string;status:Status;fieldId?:string;activityId?:string;mine:boolean;items:Line[];
  estimate:number|null;actual:number;history:{action:string;at:string;note?:string;quantity?:number;cost?:number}[]};
const statuses: Record<Status,string> = {draft:'Draft',pending:'Pending approval',approved:'Approved',rejected:'Rejected',
  partial:'Partially fulfilled',fulfilled:'Fulfilled',cancelled:'Cancelled'};
const actions: Record<Action,string> = {submit:'Submit for approval',approve:'Approve',reject:'Reject',cancel:'Cancel request',revise:'Return to draft'};
const priorities = {low:'Low',normal:'Normal',high:'High',urgent:'Urgent'};
const kindLabels = {equipment:'Equipment',supplies:'Supplies'};
const fieldOptions = (fields:{id:string;name:string}[])=>fields.map(({id,name})=>({id,label:name}));
const value = (data:FormData,key:string)=>String(data.get(key) ?? '').trim();
const optional = (data:FormData,key:string)=>value(data,key) || undefined;
const localTime = (time:string) => {
  const date = new Date(time);
  return localDateKey(date) + 'T' + date.toTimeString().slice(0,5);
};
const withOffset = (time:string) => {
  const offset = -new Date(time).getTimezoneOffset();
  const hours = String(Math.floor(Math.abs(offset)/60)).padStart(2,'0');
  const minutes = String(Math.abs(offset)%60).padStart(2,'0');
  return time + (offset<0?'-':'+') + hours + ':' + minutes;
};
const estimateLabel = (cost:number|null) => cost===null ? 'Price missing' : pkr(cost);

export function RequestPage() {
  return <PlanningFarm title="Request Form">{farm=><FarmRequests key={farm.id} farm={farm}/>}</PlanningFarm>;
}

function FarmRequests({farm}:{farm:Farm}) {
  const path = farmUrl(farm.id,'requests');
  const allowed = farm.role!=='viewer';
  const canRequest=allowed&&farm.role!=='accountant';
  const manage = canManage(farm.role);
  const owner = farm.role==='owner';
  const requests = usePlanning<Request[]>(allowed?path:undefined);
  const catalog = usePlanning<Catalog>(canRequest?path + '/catalog':undefined);
  const fields = useFarmFields(canRequest?farm.id:undefined);
  const activities = usePlanning<Activity[]>(canRequest?farmUrl(farm.id,'activities'):undefined);
  const [editor,setEditor] = useState<Request|'new'>();
  const [details,setDetails] = useState<Request>();
  const [decision,setDecision] = useState<{item:Request;action:Action}>();
  const [fulfillment,setFulfillment] = useState<{item:Request;line:Line}>();
  const [notice,setNotice] = useState('');
  const ready = Boolean(catalog.data && fields.fields && activities.data);
  function saved() {
    setEditor(undefined); setDecision(undefined); setFulfillment(undefined); setDetails(undefined);
    setNotice('Request updated.'); requests.reload();
  }
  return <>
    <div className="record-header planner-header resource-header">
      <PageHeading section={farm.name} title="Request Form">Request equipment or supplies for upcoming farm work.</PageHeading>
      {canRequest && <Button className="ws-primary" disabled={!ready} onClick={()=>setEditor('new')}><Plus size={17}/> New request</Button>}
    </div>
    {!allowed ? <EmptyState title="Request access unavailable">Your farm role can view farm records.</EmptyState> : <>
      {(catalog.error || fields.error || activities.error) && <PlanningFeedback label="Loading request options"
        error={catalog.error || fields.error || activities.error} retry={()=>{catalog.reload();activities.reload();fields.retry();}}/>}
      {!requests.data ? <PlanningFeedback label="Loading resource requests" error={requests.error} retry={requests.reload}/> :
        requests.data.length ? <div className="request-cards">{requests.data.map(item=><article className="ws-card request-card" key={item.id}>
          <div className="ws-card-heading"><span>{item.code}</span><Badge>{statuses[item.status]}</Badge></div>
          <h2>{item.title}</h2><p>{item.farmName} · {priorities[item.priority as keyof typeof priorities]} priority</p>
          <p>{scheduleTime(item.startsAt)} – {scheduleTime(item.endsAt)}</p>
          <ul>{item.items.map(line=><li key={line.id}>{line.name} · {line.quantity} {line.unit}</li>)}</ul>
          <strong>Estimated budget · {estimateLabel(item.estimate)}</strong>
          <div className="record-actions"><Button onClick={()=>setDetails(item)}>View request</Button>
            {canRequest&&item.status==='draft' && <Button disabled={!ready} onClick={()=>setEditor(item)}>Edit draft</Button>}</div>
        </article>)}</div> : <EmptyState title="No resource requests" icon={<ClipboardList size={24}/>}>Create a draft to plan equipment or supplies.</EmptyState>}
    </>}
    {editor && ready && <RequestEditor path={path} farm={farm} item={editor==='new'?undefined:editor}
      catalog={catalog.data!} fields={fields.fields!} activities={activities.data!} onClose={()=>setEditor(undefined)} onSaved={saved}/>}
    {details && <Modal title={details.title} open onClose={()=>setDetails(undefined)}>
      <div className="record-dialog">
        <p>{details.code} · {statuses[details.status]} · {details.farmName}</p>
        <p>Requested {details.requestedOn} · {scheduleTime(details.startsAt)} – {scheduleTime(details.endsAt)}</p>
        {details.description && <p>{details.description}</p>}
        <p>Estimated budget {estimateLabel(details.estimate)} · Actual cost {pkr(details.actual)}</p>
        <ul className="request-lines">{details.items.map(line=><li key={line.id}>
          <strong>{line.name}</strong><span>{line.fulfilled} of {line.quantity} {line.unit} fulfilled · {estimateLabel(line.lineTotal)} estimated</span>
          {line.rentalDays && <span>{line.rentalDays} rental days</span>}
          {line.fulfilled>0 && <span>{pkr(line.actualCost)} actual</span>}
          {manage && ['approved','partial'].includes(details.status) && line.fulfilled<line.quantity &&
            <Button onClick={()=>{setFulfillment({item:details,line});setDetails(undefined);}}>Fulfill item</Button>}
        </li>)}</ul>
        {details.history.length>0 && <div><h3>Request history</h3><ul className="request-lines">{details.history.map((event,index)=><li key={index}>
          <span>{event.action==='fulfill'?'Fulfillment recorded':actions[event.action as Action]} · {scheduleTime(event.at)}</span>
          {event.note && <span>{event.note}</span>}{event.quantity && <span>{event.quantity} fulfilled · {pkr(Number(event.cost))}</span>}
        </li>)}</ul></div>}
        <div className="record-actions">
          {canRequest&&availableActions(details,owner,manage).map(action=><Button key={action} onClick={()=>{
            setDecision({item:details,action});setDetails(undefined);
          }}>{actions[action]}</Button>)}
        </div>
      </div>
    </Modal>}
    {decision && <RecordEditor title={actions[decision.action]} path={path + '/' + decision.item.id + '/actions'}
      payload={data=>({action:decision.action,note:optional(data,'note')})} onClose={()=>setDecision(undefined)} onSaved={saved}>
      <p>{decision.item.code} · {decision.item.title}</p>
      <label className="ws-field">Note<textarea name="note" rows={3} maxLength={500}/></label>
    </RecordEditor>}
    {fulfillment && <FulfillmentEditor {...fulfillment} path={path} fields={fields.fields ?? []} onClose={()=>setFulfillment(undefined)} onSaved={saved}/>}
    {notice && <Toast message={notice} onDismiss={()=>setNotice('')}/>}
  </>;
}

function availableActions(item:Request,owner:boolean,manage:boolean):Action[] {
  const result:Action[] = [];
  if (item.status==='draft') result.push('submit');
  if (owner && item.status==='pending') result.push('approve','reject');
  if (item.status==='pending' || item.status==='rejected') result.push('revise');
  if (((manage || item.mine) && ['draft','pending'].includes(item.status)) || (owner && ['approved','partial'].includes(item.status))) result.push('cancel');
  return result;
}

type DraftLine = {key:string;kind:Kind;category:string;choice:string;quantity:string;days:string;estimate:string};
const newLine = ():DraftLine => ({key:crypto.randomUUID(),kind:'equipment',category:'',choice:'',quantity:'1',days:'',estimate:''});
type EditorProps = {path:string;onClose:()=>void;onSaved:()=>void};

function RequestEditor({path,item,farm,catalog,fields,activities,onClose,onSaved}:EditorProps & {
  item?:Request;farm:Farm;catalog:Catalog;fields:{id:string;name:string}[];activities:Activity[];
}) {
  const [fieldId,setFieldId] = useState(item?.fieldId ?? '');
  const [activityId,setActivityId] = useState(item?.activityId ?? '');
  const [lines,setLines] = useState<DraftLine[]>(()=>item?.items.map(line=>({
    key:line.id,kind:line.kind,category:line.category,choice:line.itemId ?? line.name,quantity:String(line.quantity),
    days:String(line.rentalDays ?? ''),estimate:line.estimateSource==='manual'?String(line.unitEstimate ?? ''):'',
  })) ?? [newLine()]);
  const choice = (line:DraftLine)=>catalog[line.kind].find(option=>option.category===line.category && (option.id ?? option.name)===line.choice);
  const lineTotal = (line:DraftLine) => {
    const price = line.estimate!==''?Number(line.estimate):line.kind==='equipment'&&!line.days?null:choice(line)?.price ?? null;
    return price===null ? null : price*Number(line.quantity)*Number(line.days || 1);
  };
  const total = lines.map(lineTotal);
  function change(key:string,patch:Partial<DraftLine>) { setLines(previous=>previous.map(line=>line.key===key?{...line,...patch}:line)); }
  return <RecordEditor title={item?'Edit request':'New resource request'} path={path} id={item?.id} onSaved={onSaved} onClose={onClose} payload={data=>({
    title:value(data,'title'),fieldId:fieldId || undefined,activityId:activityId || undefined,requestedOn:value(data,'requestedOn'),
    startsAt:withOffset(value(data,'startsAt')),endsAt:withOffset(value(data,'endsAt')),
    priority:value(data,'priority'),description:value(data,'description'),
    items:lines.map(line=>({kind:line.kind,itemId:choice(line)?.id,name:choice(line)?.name,category:line.category,
      quantity:Number(line.quantity),rentalDays:line.days?Number(line.days):undefined,unitEstimate:line.estimate!==''?Number(line.estimate):undefined})),
  })}>
    <div className="request-editor">
      <div className="resource-form-grid">
        <Field label="Request title" name="title" required maxLength={120} defaultValue={item?.title}/>
        <Field label="Farm" readOnly value={farm.name}/>
        <Options label="Field" name="field" optional options={fieldOptions(fields)} value={fieldId}
          onChange={next=>{setFieldId(next);if (activities.find(activity=>activity.id===activityId)?.fieldId!==next) setActivityId('');}}/>
        <Options label="Related activity" name="activity" optional value={activityId}
          options={activities.filter(activity=>(!fieldId || activity.fieldId===fieldId) && (activity.status!=='cancelled' || activity.id===activityId))
            .map(activity=>({id:activity.id,label:activityKinds[activity.kind] + ' · ' + activity.fieldName + ' · ' + scheduleTime(activity.startsAt)}))}
          onChange={next=>{setActivityId(next);const activity=activities.find(entry=>entry.id===next); if(activity) setFieldId(activity.fieldId);}}/>
        <Field label="Requested date" name="requestedOn" type="date" required defaultValue={item?.requestedOn ?? localDateKey(new Date())}/>
        <Options label="Priority" name="priority" options={optionList(priorities)} value={item?.priority ?? 'normal'}/>
        <Field label="Required start" name="startsAt" type="datetime-local" required defaultValue={item?localTime(item.startsAt):undefined}/>
        <Field label="Required end" name="endsAt" type="datetime-local" required defaultValue={item?localTime(item.endsAt):undefined}/>
      </div>
      <label className="ws-field">Description<textarea name="description" rows={3} maxLength={1800} defaultValue={item?.description}/></label>
      {lines.map((line,index)=>{
        const options = catalog[line.kind];
        const groups = [...new Set(options.map(entry=>entry.category))];
        const picked = choice(line);
        const price = line.kind==='supplies' || line.days ? picked?.price : null;
        return <fieldset className="resource-registration" key={line.key}><legend>Item {index+1}</legend>
          <div className="resource-form-grid">
            <Options label="Resource category" name={line.key+'kind'} options={optionList(kindLabels)} value={line.kind}
              onChange={next=>change(line.key,{kind:next as Kind,category:'',choice:'',estimate:'',days:''})}/>
            <Options label="Type" name={line.key+'type'} options={groups.map(id=>({id,label:categories[id as keyof typeof categories] ?? id}))}
              value={line.category} onChange={category=>change(line.key,{category,choice:'',estimate:''})}/>
            <Options label="Item name" name={line.key+'item'} options={options.filter(entry=>entry.category===line.category).map(entry=>({id:entry.id ?? entry.name,label:entry.name}))}
              value={line.choice} onChange={next=>change(line.key,{choice:next,estimate:''})}/>
            <Field label="Quantity" type="number" min={line.kind==='equipment'?1:.0001} max={line.kind==='equipment'?50:99999999}
              step={line.kind==='equipment'?1:.0001} required value={line.quantity} onChange={event=>change(line.key,{quantity:event.target.value})}/>
            <Field label="Unit" value={picked?.unit ?? (line.kind==='equipment'?'count':'')} readOnly/>
            {line.kind==='equipment' && <Field label="Rental days (optional)" type="number" min="1" max="3660" step="1"
              value={line.days} onChange={event=>change(line.key,{days:event.target.value})}/>}
            <Field label={line.days?'Estimated cost per asset per day (PKR)':'Estimated cost per unit (PKR)'} type="number" min="0" max="999999999"
              step=".0001" placeholder={price==null?'Price missing':String(price)} value={line.estimate}
              onChange={event=>change(line.key,{estimate:event.target.value})}/>
          </div>
          <div className="record-actions"><span>{price==null?'Catalog price missing':'Catalog price ' + pkr(price)} · Line total {estimateLabel(lineTotal(line))}</span>
            {lines.length>1 && <Button onClick={()=>setLines(previous=>previous.filter(entry=>entry.key!==line.key))}>Remove item</Button>}</div>
        </fieldset>;
      })}
      <div className="record-actions"><Button disabled={lines.length>=30} onClick={()=>setLines(previous=>[...previous,newLine()])}><Plus size={16}/> Add item</Button>
        <strong>Estimated budget · {total.some(cost=>cost===null)?'Incomplete pricing':pkr(total.reduce<number>((sum,cost)=>sum+(cost ?? 0),0))}</strong></div>
    </div>
  </RecordEditor>;
}

function FulfillmentEditor({item,line,path,fields,onClose,onSaved}:EditorProps & {item:Request;line:Line;fields:{id:string;name:string}[]}) {
  const equipment = line.kind==='equipment';
  const [operationId] = useState(()=>crypto.randomUUID());
  const assets = usePlanning<{id:string;name:string;code:string}[]>(equipment?path + '/' + item.id + '/assets/' + line.id:undefined);
  const remaining = Math.round((line.quantity-line.fulfilled)*10000)/10000;
  return <RecordEditor title={'Fulfill ' + line.name} path={path + '/' + item.id + '/fulfill'} onSaved={onSaved} onClose={onClose} payload={data=>({
    operationId,lineId:line.id,quantity:equipment?undefined:Number(value(data,'quantity')),assets:equipment?data.getAll('asset'):undefined,
    fieldId:optional(data,'fieldId'),actualUnitCost:optional(data,'actualUnitCost')===undefined?undefined:Number(value(data,'actualUnitCost')),
  })}>
    <p>Remaining: {remaining} {line.unit}</p>
    {equipment ? <>
      {!item.fieldId && !item.activityId && <Options label="Allocation field" name="fieldId" options={fieldOptions(fields)}/>}
      {!assets.data ? <PlanningFeedback label="Loading available assets" error={assets.error} retry={assets.reload}/> :
        <fieldset className="resource-registration"><legend>Available assets</legend>
          {assets.data.length ? assets.data.map(asset=><label className="request-asset" key={asset.id}><input type="checkbox" name="asset" value={asset.id}/>{asset.name} · {asset.code}</label>)
            : <p>No matching equipment is available for these dates.</p>}</fieldset>}
      <Field label="Actual cost per asset for this allocation (PKR)" name="actualUnitCost" type="number" required min="0" max="999999999" step=".0001"/>
    </> : <>
      <Field label="Quantity to issue" name="quantity" type="number" min=".0001" max={remaining} step=".0001" required/>
      <Field label="Actual cost per unit if receipt price is missing (PKR)" name="actualUnitCost" type="number" min="0" max="999999999" step=".0001"/>
    </>}
  </RecordEditor>;
}
