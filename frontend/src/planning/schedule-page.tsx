import { useState } from 'react';
import { Link,useSearchParams } from 'react-router';
import { CalendarDays, ChevronLeft, ChevronRight, List, Plus } from 'lucide-react';
import { accountApi } from '../auth/supabase';
import { RecordDelete } from '../farms/record-forms';
import { canManage, useFarmFields } from '../farms/records';
import type { Farm } from '../farms/records';
import { Button, EmptyState, Field, Modal, PageHeading, Toast } from '../ui/workspace-ui';
import { ActivityItems, optionList, Options, PlanningFarm, PlanningFeedback, RecordEditor } from './planning-ui';
import { activityKinds, activityStatus, activityUnits, dateLabel, farmUrl, isOverdue, isPending, localDateKey, scheduleTime, usePlanning } from './planning-data';
import type { Activity, CropPlan, Kind } from './planning-data';

type Filter = 'all' | 'upcoming' | 'overdue';
const weekdays = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const monthLabel = new Intl.DateTimeFormat(undefined, {month:'long',year:'numeric'});
const dayLabel = new Intl.DateTimeFormat(undefined, {dateStyle:'full'});

export function SchedulePage() {
  return <PlanningFarm title="Activity Scheduler">{farm => <Schedule key={farm.id} farm={farm}/>}</PlanningFarm>;
}

function Schedule({farm}: {farm:Farm}) {
  const [params,setParams] = useSearchParams();
  const activityId = params.get('activity');
  const schedule = usePlanning<Activity[]>(farm.role !== 'viewer' ? farmUrl(farm.id,'activities') : undefined);
  const fieldList = useFarmFields(canManage(farm.role) ? farm.id : undefined);
  const [view, setView] = useState<'calendar'|'list'>('calendar');
  const [filter, setFilter] = useState<Filter>('all');
  const [month, setMonth] = useState(new Date());
  const [selected, setSelected] = useState<string>();
  const [editor, setEditor] = useState<Activity | 'new'>();
  const [removing, setRemoving] = useState<Activity>();
  const [resourceActivity, setResourceActivity] = useState<Activity>();
  const [notice, setNotice] = useState('');
  const writable = canManage(farm.role);
  const all = schedule.data ?? [];
  const linked = usePlanning<Omit<Activity,'kind'> & {kind:string}>(activityId && schedule.data && !all.some(item=>item.id===activityId)
    ?farmUrl(farm.id,'activities/'+encodeURIComponent(activityId)):undefined);
  const activities = all.filter(item => filter === 'all' || (filter === 'overdue' ? isOverdue(item) : isPending(item) && !isOverdue(item)));
  const onDay = (item: Activity, day: string) => localDateKey(new Date(item.startsAt)) <= day &&
    localDateKey(new Date(new Date(item.endsAt).getTime() - 1)) >= day;
  const visible = view === 'calendar' && selected ? activities.filter(item => onDay(item,selected)) : activities;
  const scheduled = activityId ? all.filter(item=>item.id===activityId) : view === 'calendar' && !selected ? visible.filter(item =>
    onDay(item, localDateKey(new Date(month.getFullYear(),month.getMonth(),1))) ||
    localDateKey(new Date(item.startsAt)).startsWith(localDateKey(month).slice(0,7))) : visible;

  function saved(message:string) {
    setEditor(undefined);
    setRemoving(undefined);
    setNotice(message);
    schedule.reload();
  }

  function changeMonth(direction:number) {
    setMonth(new Date(month.getFullYear(),month.getMonth()+direction,1));
    setSelected(undefined);
  }

  return <>
    <div className="record-header planner-header">
      <PageHeading section={farm.name} title="Activity Scheduler">Coordinate irrigation, fertilizer and pesticide applications. Times use your browser’s local time zone.</PageHeading>
      {writable && <Button className="ws-primary" disabled={!fieldList.fields?.length} onClick={() => setEditor('new')}><Plus size={17}/> Schedule activity</Button>}
    </div>
    {farm.role === 'viewer' ? <section className="ws-card"><EmptyState title="Schedule access unavailable">The scheduler is available to owners, managers and assigned workers.</EmptyState></section> :
      !schedule.data ? <PlanningFeedback label="Loading activity schedule" error={schedule.error} retry={schedule.reload}/> : <>
        {writable && !fieldList.fields?.length && <p className="planner-note">{fieldList.error || (fieldList.fields ? 'Add a field before scheduling an activity.' : 'Loading field assignments…')}</p>}
        <div className="planner-toolbar">
          <div className="planner-switch" aria-label="Schedule view">
            <Button aria-pressed={view === 'calendar'} onClick={() => setView('calendar')}><CalendarDays size={16}/> Calendar</Button>
            <Button aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={16}/> List</Button>
          </div>
          <div className="planner-switch" aria-label="Filter tasks">
            <Button aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All</Button>
            <Button aria-pressed={filter === 'upcoming'} onClick={() => setFilter('upcoming')}>Upcoming <small>{all.filter(item => isPending(item) && !isOverdue(item)).length}</small></Button>
            <Button aria-pressed={filter === 'overdue'} onClick={() => setFilter('overdue')}>Overdue <small>{all.filter(isOverdue).length}</small></Button>
          </div>
        </div>
        <div className={!activityId && view === 'calendar' ? 'planner-schedule-grid' : undefined}>
          {!activityId && view === 'calendar' && <section className="ws-card planner-calendar" aria-label="Activity calendar">
            <div className="planner-calendar-header">
              <h2 aria-live="polite">{monthLabel.format(month)}</h2>
              <div className="record-actions">
                <Button aria-label="Previous month" onClick={() => changeMonth(-1)}><ChevronLeft size={17}/></Button>
                <Button onClick={() => { const now = new Date(); setMonth(now); setSelected(localDateKey(now)); }}>Today</Button>
                <Button aria-label="Next month" onClick={() => changeMonth(1)}><ChevronRight size={17}/></Button>
              </div>
            </div>
            <Calendar month={month} selected={selected} onSelect={setSelected} activities={activities} onDay={onDay}/>
          </section>}
          <section className="ws-card planner-task-list">
            <div className="ws-card-heading"><h2>{activityId?'Linked activity':view === 'calendar' ? selected ? dayLabel.format(new Date(selected + 'T12:00')) : 'This month' : 'Scheduled activities'}</h2>
              {activityId?<Button onClick={()=>setParams({})}>Show all activities</Button>:
                view === 'calendar' && selected && <Button onClick={() => setSelected(undefined)}>Show month</Button>}</div>
            {activityId && !scheduled.length ? linked.data ? <div>
              <strong>{linked.data.kind} · {linked.data.fieldName}</strong>
              <p>{scheduleTime(linked.data.startsAt)} – {scheduleTime(linked.data.endsAt)} · {activityStatus[linked.data.status]}</p>
              {linked.data.description&&<p>{linked.data.description}</p>}
            </div> : <PlanningFeedback label="Loading linked activity" error={linked.error} retry={linked.reload}/> :
              <ActivityItems activities={scheduled} empty={filter === 'overdue' ? 'No overdue activities' : 'No matching activities'}
                manage={writable} onEdit={setEditor} onRemove={setRemoving} onResources={writable ? setResourceActivity : undefined}
                onProgress={farm.role==='supervisor'?(item,status)=>void accountApi.patch(farmUrl(farm.id,'activities')+'/'+item.id+'/progress',{status})
                  .then(()=>saved('Activity updated.')).catch(()=>setNotice('Activity could not be updated. Refresh and try again.')):undefined}/>}
          </section>
        </div>
      </>}
    {editor && <ActivityEditor farm={farm} fields={fieldList.fields ?? []} item={editor === 'new' ? undefined : editor}
      onClose={() => setEditor(undefined)} onSaved={() => saved('Activity saved.')}/>}
    {removing && <RecordDelete title="Delete activity" detail={`Delete this ${activityKinds[removing.kind].toLowerCase()} activity for ${removing.fieldName}?`}
      onClose={() => setRemoving(undefined)} onDelete={async () => {
        await accountApi.delete(farmUrl(farm.id,'activities') + '/' + removing.id);
        saved('Activity deleted.');
      }}/>}
    {resourceActivity && <Modal title="Activity resources" open onClose={() => setResourceActivity(undefined)}>
      <div className="record-dialog">
        <p>{activityKinds[resourceActivity.kind]} · {resourceActivity.fieldName}</p>
        <Link className="ws-inline-link" to={'/dashboard/equipment?activity=' + resourceActivity.id}>Equipment allocations</Link>
        <Link className="ws-inline-link" to={'/dashboard/workforce?activity=' + resourceActivity.id}>Worker assignments</Link>
        {resourceActivity.status === 'completed' && <Link className="ws-inline-link" to={'/dashboard/inventory?activity=' + resourceActivity.id}>Inventory consumption</Link>}
      </div>
    </Modal>}
    {notice && <Toast message={notice} onDismiss={() => setNotice('')}/>}
  </>;
}

function Calendar({month,selected,onSelect,activities,onDay}: {
  month:Date; selected?:string; onSelect:(day:string)=>void; activities:Activity[]; onDay:(item:Activity,day:string)=>boolean;
}) {
  const start = new Date(month.getFullYear(),month.getMonth(),1);
  const offset = (start.getDay()+6)%7;
  const count = Math.ceil((offset + new Date(month.getFullYear(),month.getMonth()+1,0).getDate())/7)*7;
  const today = localDateKey(new Date());
  return <div className="calendar-grid">
    {weekdays.map(day => <span key={day} className="calendar-weekday">{day}</span>)}
    {Array.from({length:count},(_,index) => {
      const day = new Date(start.getFullYear(),start.getMonth(),index-offset+1);
      const key = localDateKey(day);
      const tasks = activities.filter(item => onDay(item,key));
      return <button key={key} type="button" className={day.getMonth() === month.getMonth() ? 'calendar-day' : 'calendar-day outside'}
        aria-current={today === key ? 'date' : undefined} aria-pressed={selected === key}
        aria-label={dayLabel.format(day) + (tasks.length ? ', ' + tasks.length + ' activities' : '')}
        onClick={() => onSelect(key)}>
        <span>{day.getDate()}</span>{tasks.length > 0 && <small className={tasks.some(isOverdue) ? 'calendar-warning' : ''}>{tasks.length}</small>}
      </button>;
    })}
  </div>;
}

function localTimeValue(value?: string) {
  if (!value) return '';
  const date = new Date(value);
  return localDateKey(date) + 'T' + String(date.getHours()).padStart(2,'0') + ':' + String(date.getMinutes()).padStart(2,'0');
}

function ActivityEditor({farm,fields,item,onClose,onSaved}: {
  farm:Farm; fields:Array<{id:string;name:string}>; item?:Activity; onClose:()=>void; onSaved:()=>void;
}) {
  const crops = usePlanning<CropPlan>(farmUrl(farm.id,'crops'));
  const [field,setField] = useState(item?.fieldId ?? '');
  const [cycle,setCycle] = useState(item?.cycleId ?? '');
  const [kind,setKind] = useState<Kind>(item?.kind ?? 'irrigation');
  const [unit,setUnit] = useState(item?.unit ?? '');
  const cycleOptions = crops.data?.cycles.filter(row => row.fieldId === field)
    .map(row => ({id:row.id,label:row.cropName + ' · ' + row.seasonName + ' · ' + dateLabel(row.startsOn)})) ?? [];
  if (item?.cycleId && item.cropName && !crops.data && field === item.fieldId) cycleOptions.push({id:item.cycleId,label:item.cropName});

  return <RecordEditor title={item ? 'Edit activity' : 'Schedule activity'} path={farmUrl(farm.id,'activities')} id={item?.id}
    onClose={onClose} onSaved={onSaved} payload={input => {
      const values = Object.fromEntries(input);
      return {...values,startsAt:new Date(String(values.startsAt)).toISOString(),endsAt:new Date(String(values.endsAt)).toISOString(),
        cycleId:values.cycleId || null,quantity:values.quantity ? Number(values.quantity) : null,unit:values.unit || null,
        description:String(values.description).trim() || null};
    }}>
    <Options label="Activity type" name="kind" options={optionList(activityKinds)} value={kind}
      onChange={value => {setKind(value as Kind);setUnit('');}}/>
    <Options label="Field" name="fieldId" options={fields.map(row=>({id:row.id,label:row.name}))} value={field}
      onChange={value => {setField(value);setCycle('');}}/>
    <Options label="Crop cycle (optional)" name="cycleId" optional options={cycleOptions} value={cycle} onChange={setCycle}/>
    <div className="planner-form-pair">
      <Field label="Starts" name="startsAt" type="datetime-local" required defaultValue={localTimeValue(item?.startsAt)}/>
      <Field label="Ends" name="endsAt" type="datetime-local" required defaultValue={localTimeValue(item?.endsAt)}/>
    </div>
    <div className="planner-form-pair">
      <Field label="Quantity (optional)" name="quantity" type="number" min="0.0001" step="0.0001" defaultValue={item?.quantity ?? ''}/>
      <Options label="Unit" name="unit" optional options={activityUnits[kind].map(value => ({id:value,label:value}))} value={unit} onChange={setUnit}/>
    </div>
    <label className="ws-field">Description<textarea name="description" rows={2} maxLength={1500} defaultValue={item?.description ?? ''}/></label>
    <Options label="Status" name="status" options={optionList(activityStatus)} value={item?.status ?? 'planned'}/>
  </RecordEditor>;
}
