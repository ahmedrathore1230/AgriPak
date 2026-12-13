
import { useState } from 'react';
import { Field } from '../ui/workspace-ui';
import { Options, optionList, RecordEditor } from '../planning/planning-ui';
import { activityKinds, activityStatus, localDateKey, scheduleTime } from '../planning/planning-data';
import type { Activity } from '../planning/planning-data';
import { canAllocate, categories, conditions, maintenance, resources, units } from './resource-data';
import type { Booking, ResourceKind, ResourceRecord } from './resource-data';
import { readDetails, Registration } from './resource-registration';
import type { Details } from './resource-registration';

interface EditorProps { path: string; onClose: () => void; onSaved: () => void }
const availability = {available:'Available',unavailable:'Unavailable'};
const value = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
function localTime(value: string | Date) {
  const date = new Date(value);
  return localDateKey(date) + 'T' + String(date.getHours()).padStart(2,'0') + ':' + String(date.getMinutes()).padStart(2,'0');
}

export function CatalogEditor({kind,item,privateDetails,fullWorker,...editor}: EditorProps & {
  kind:ResourceKind;item?:ResourceRecord;privateDetails?:Details;fullWorker?:boolean;
}) {
  const label = resources[kind].item;
  return <RecordEditor {...editor} id={item?.id} title={item ? 'Edit ' + label : 'Add ' + label} payload={form => {
    const name = value(form,'name');
    const active = value(form,'availability') === 'available';
    if (kind === 'equipment') return {name,active,machineryType:value(form,'detail-subcategory'),condition:value(form,'condition'),maintenance:value(form,'maintenance'),details:readDetails(form)};
    if (kind === 'workforce') return {name,active,phone:value(form,'phone'),specialization:value(form,'specialization'),details:fullWorker ? readDetails(form) : undefined};
    return {name,category:value(form,'category'),unit:item?.unit ?? value(form,'unit'),minimumStock:Number(value(form,'minimumStock'))};
  }}>
    {item?.code && <Field label="Code" readOnly value={item.code}/>}
    {item?.linked && <p className="planner-note">Account link is managed through farm membership.</p>}
    <Field label="Name" name="name" defaultValue={item?.name} required maxLength={120}/>
    {kind === 'equipment' && <>
      <Options label="Condition" name="condition" options={optionList(conditions)} value={item?.condition ?? 'serviceable'}/>
      <Options label="Maintenance status" name="maintenance" options={optionList(maintenance)} value={item?.maintenance ?? 'clear'}/>
    </>}
    {kind === 'workforce' && <>
      <Field label="Contact phone" name="phone" type="tel" defaultValue={item?.phone ?? ''} maxLength={80} required={fullWorker}/>
      <Field label="Specialization" name="specialization" defaultValue={item?.specialization ?? ''} maxLength={120} required={fullWorker}/>
    </>}
    {kind === 'inventory' ? <>
      <Options label="Category" name="category" options={optionList(categories)} value={item?.category}/>
      {item?.unit ? <Field label="Unit" value={units[item.unit]} readOnly/> : <Options label="Unit" name="unit" options={optionList(units)}/>}
      <Field label="Minimum stock" name="minimumStock" type="number" min="0" max="999999999" step="0.0001" defaultValue={item?.minimumStock ?? 0} required/>
    </> : <Options label="Availability" name="availability" options={optionList(availability)} value={item?.active === false ? 'unavailable' : 'available'}/>}
    {(kind === 'equipment' || fullWorker) && <Registration worker={kind === 'workforce'} details={fullWorker ? privateDetails : item?.details}/>}
  </RecordEditor>;
}

function activityLabel(item: Activity) {
  return activityKinds[item.kind] + ' · ' + item.fieldName + ' · ' + scheduleTime(item.startsAt);
}

export function BookingEditor({kind,item,recordId,activity,records,activities,fields,...editor}: EditorProps & {
  kind: 'equipment' | 'workforce'; item?: Booking; recordId?: string; activity?: Activity;
  records: ResourceRecord[]; activities: Activity[]; fields: {id:string;name:string}[];
}) {
  const [activityId,setActivityId] = useState(activity?.id ?? item?.activityId ?? '');
  const [fieldId,setFieldId] = useState(item?.fieldId ?? '');
  const [startsAt,setStartsAt] = useState(item ? localTime(item.startsAt) : activity ? localTime(activity.startsAt) : '');
  const [endsAt,setEndsAt] = useState(item ? localTime(item.endsAt) : activity ? localTime(activity.endsAt) : '');
  const selected = activities.find(event => event.id === activityId);
  const noun = kind === 'equipment' ? 'allocation' : 'assignment';
  return <RecordEditor {...editor} id={item?.id} title={item ? 'Edit ' + noun : 'New ' + noun} payload={form => ({
    resourceId:value(form,'resourceId'),activityId:activityId || undefined,fieldId:activityId ? undefined : fieldId,
    startsAt:new Date(startsAt).toISOString(),endsAt:new Date(endsAt).toISOString(),status:value(form,'status'),
    duty:kind === 'workforce' ? value(form,'duty') : undefined,
  })}>
    <Options label={kind === 'equipment' ? 'Equipment' : 'Worker'} name="resourceId" value={item?.resourceId ?? recordId}
      options={records.filter(record => canAllocate(record) || record.id === item?.resourceId).map(record => ({id:record.id,label:record.name}))}/>
    <Options label="Activity" name="activityId" optional value={activityId}
      options={activities.filter(event => event.status !== 'cancelled' || event.id === item?.activityId).map(event => ({id:event.id,label:activityLabel(event)}))}
      onChange={next => {
        setActivityId(next);
        const event = activities.find(entry => entry.id === next);
        if (event) { setStartsAt(localTime(event.startsAt)); setEndsAt(localTime(event.endsAt)); }
      }}/>
    {selected ? <Field label="Field" value={selected.fieldName} readOnly/> :
      <Options label="Field" name="fieldId" value={fieldId} onChange={setFieldId} options={fields.map(field => ({id:field.id,label:field.name}))}/>}
    <div className="resource-form-grid">
      <Field label="Starts" type="datetime-local" value={startsAt} onChange={event => setStartsAt(event.target.value)} required/>
      <Field label="Ends" type="datetime-local" min={startsAt} value={endsAt} onChange={event => setEndsAt(event.target.value)} required/>
    </div>
    <Options label="Status" name="status" options={optionList(activityStatus)} value={item?.status ?? 'planned'}/>
    {kind === 'workforce' && <Field label="Duty" name="duty" defaultValue={item?.duty ?? ''} maxLength={160}/>}
  </RecordEditor>;
}

export function MovementEditor({activity,activities,recordId,records,...editor}: EditorProps & {
  activity?: Activity; activities: Activity[]; recordId?: string; records: ResourceRecord[];
}) {
  const [requestId] = useState(() => crypto.randomUUID());
  const [itemId,setItemId] = useState(recordId ?? '');
  const [direction,setDirection] = useState(activity ? 'out' : 'in');
  const [activityId,setActivityId] = useState(activity?.id ?? '');
  const selected = records.find(item => item.id === itemId);
  return <RecordEditor {...editor} title={activity ? 'Record activity consumption' : 'Record stock movement'} payload={form => ({
    itemId,requestId,direction,quantity:Number(value(form,'quantity')),
    occurredAt:new Date(value(form,'occurredAt')).toISOString(),
    unitCost:value(form,'unitCost') ? Number(value(form,'unitCost')) : undefined,
    activityId:direction === 'out' ? activityId || undefined : undefined,notes:value(form,'notes'),
    supplier:value(form,'supplier') || undefined,purchaseDate:value(form,'purchaseDate') || undefined,
  })}>
    <Options label="Inventory item" name="itemId" options={records.map(item => ({id:item.id,label:item.name}))} value={itemId} onChange={setItemId}/>
    {selected && <p className="planner-note">On hand {selected.stock} {selected.unit && units[selected.unit]}</p>}
    {activity ? <Field label="Completed activity" value={activityLabel(activity)} readOnly/> :
      <Options label="Movement" name="direction" options={optionList({in:'Stock in',out:'Stock out'})} value={direction} onChange={setDirection}/>}
    {!activity && direction === 'out' && <Options label="Completed activity" name="activityId" optional
      options={activities.filter(event => event.status === 'completed').map(event => ({id:event.id,label:activityLabel(event)}))}
      value={activityId} onChange={setActivityId}/>}
    <div className="resource-form-grid">
      <Field label={selected?.unit ? 'Quantity (' + units[selected.unit] + ')' : 'Quantity'} name="quantity" type="number" step="0.0001" min="0.0001" max="99999999" required/>
      <Field label="Cost per unit" name="unitCost" type="number" step="0.0001" min="0" max="999999999"/>
    </div>
    <Field label="Movement date" name="occurredAt" type="datetime-local" required defaultValue={localTime(new Date())}/>
    {direction === 'in' && <div className="resource-form-grid">
      <Field label="Supplier" name="supplier" maxLength={160}/>
      <Field label="Purchase date" name="purchaseDate" type="date"/>
    </div>}
    <label className="ws-field">Notes<textarea name="notes" rows={2} maxLength={500}/></label>
  </RecordEditor>;
}
