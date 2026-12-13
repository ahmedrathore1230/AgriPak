
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Boxes, Plus } from 'lucide-react';
import { accountApi } from '../auth/supabase';
import { RecordDelete } from '../farms/record-forms';
import { canManage, useFarmFields } from '../farms/records';
import type { Farm } from '../farms/records';
import { activityKinds, activityStatus, farmUrl, scheduleTime, usePlanning } from '../planning/planning-data';
import type { Activity } from '../planning/planning-data';
import { optionList, Options, PlanningFarm, PlanningFeedback } from '../planning/planning-ui';
import { Badge, Button, EmptyState, Field, Modal, PageHeading, Toast } from '../ui/workspace-ui';
import { BookingEditor, CatalogEditor, MovementEditor } from './resource-editors';
import { canAllocate, categories, conditions, lowStock, maintenance, pkr, resources, units } from './resource-data';
import type { Booking, ResourceData, ResourceKind, ResourceRecord } from './resource-data';
import { equipmentCategories, RegistrationDetails } from './resource-registration';
import type { Details } from './resource-registration';
import './resources.css';

export function ResourcePage({kind}: {kind:ResourceKind}) {
  return <PlanningFarm title={resources[kind].title}>{farm =>
    <FarmResources key={farm.id + kind} kind={kind} farm={farm}/>}</PlanningFarm>;
}

function FarmResources({farm,kind}: {farm:Farm;kind:ResourceKind}) {
  const [params,setParams] = useSearchParams();
  const activityId = params.get('activity');
  const path = farmUrl(farm.id,'resources/' + kind);
  const writable = canManage(farm.role);
  const catalog = usePlanning<ResourceData>(writable ? path : undefined);
  const schedule = usePlanning<Activity[]>(writable ? farmUrl(farm.id,'activities') : undefined);
  const fields = useFarmFields(writable && kind !== 'inventory' ? farm.id : undefined);
  const [view,setView] = useState<'catalog'|'history'|'assets'>('catalog');
  const [search,setSearch] = useState('');
  const [filter,setFilter] = useState('');
  const [editor,setEditor] = useState<ResourceRecord | 'new'>();
  const [selectedDetail,setSelectedDetail] = useState<ResourceRecord>();
  const [action,setAction] = useState<{recordId?:string; booking?:Booking}>();
  const [removing,setRemoving] = useState<{id:string;label:string;booking?:boolean}>();
  const [notice,setNotice] = useState('');
  const info = resources[kind];
  const records = catalog.data?.records ?? [];
  const fullWorker = kind === 'workforce' && farm.role === 'owner';
  const privateId = fullWorker ? (editor && editor !== 'new' ? editor.id : selectedDetail?.id) : undefined;
  const privateWorker = usePlanning<Details>(privateId ? path + '/' + privateId + '/private' : undefined);
  const assets = usePlanning<ResourceData>(kind === 'inventory' && writable && view === 'assets' ? farmUrl(farm.id,'resources/equipment') : undefined);
  const activity = schedule.data?.find(item => item.id === activityId);
  const historyLabel = kind === 'inventory' ? 'Stock history' : kind === 'equipment' ? 'Allocations' : 'Assignments';
  const actionLabel = kind === 'inventory' ? 'Record movement' : kind === 'equipment' ? 'Allocate equipment' : 'Assign worker';
  const ready = Boolean(catalog.data && schedule.data && (kind === 'inventory' || fields.fields));
  const hasAvailable = records.some(item => kind === 'inventory' || canAllocate(item));
  const canStart = ready && hasAvailable && (kind === 'inventory' || Boolean(fields.fields?.length));
  const qualifiers: Record<string,string> = kind === 'inventory'
    ? {low:'Low stock',healthy:'Above minimum',...categories} : {available:'Available',unavailable:'Unavailable',
      ...Object.fromEntries(Object.keys(equipmentCategories).filter(()=>kind==='equipment').map(category=>[category,category]))};
  const searchTerm = search.trim().toLowerCase();
  const matches = (...words: (string | null | undefined)[]) => words.some(word => word?.toLowerCase().includes(searchTerm));
  const filtered = records.filter(item => matches(item.name,item.code,item.machineryType,item.specialization,item.category,item.designation,
    String(item.details?.manufacturer ?? ''),String(item.details?.model ?? ''),String(item.details?.serial ?? '')) &&
    (!filter || (kind === 'inventory' ? ['low','healthy'].includes(filter) ? lowStock(item) === (filter==='low') : item.category===filter
      : ['available','unavailable'].includes(filter) ? Boolean(canAllocate(item)) === (filter==='available') : item.details?.category===filter)));
  const bookings = catalog.data?.bookings?.filter(item => (!activityId || item.activityId === activityId) &&
    (!searchTerm || matches(item.resourceName,item.fieldName,item.duty)) && (!filter || item.status === filter)) ?? [];
  const movements = catalog.data?.movements?.filter(item => (!activityId || item.activityId === activityId) &&
    (!searchTerm || matches(item.name,item.notes)) && (!filter || item.direction === filter)) ?? [];
  const inHistory = view === 'history' || Boolean(activityId);
  function changeView(next: typeof view) {
    setView(next);
    setSearch('');
    setFilter('');
    if (activityId) setParams({}, {replace:true});
  }
  function saved(message: string) {
    setAction(undefined);
    setEditor(undefined);
    setRemoving(undefined);
    setNotice(message);
    catalog.reload();
  }

  return <>
    <div className="record-header planner-header resource-header">
      <PageHeading section={farm.name} title={info.title}>{info.description}</PageHeading>
      {writable && <div className="record-actions">
        <Button disabled={!canStart || Boolean(activityId && (!activity || (kind === 'inventory' && activity.status !== 'completed') ||
          (kind !== 'inventory' && activity.status === 'cancelled')))} onClick={() => setAction({})}>
          {activity && kind === 'inventory' ? 'Record consumption' : actionLabel}
        </Button>
        {(kind !== 'workforce' || fullWorker) && <Button className="ws-primary" onClick={() => setEditor('new')}><Plus size={17}/> Add {info.item}</Button>}
      </div>}
    </div>
    {!writable ? <section className="ws-card"><EmptyState title="Access restricted">Owners and managers can manage farm resources.</EmptyState></section>
      : !catalog.data ? <PlanningFeedback label="Loading farm resources" error={catalog.error} retry={catalog.reload}/>
      : <>
        {activityId && <p className="planner-note">{activity
          ? <>{activityKinds[activity.kind]} · {activity.fieldName} · {scheduleTime(activity.startsAt)} · <Link to="/dashboard/activity">Back to scheduler</Link></>
          : schedule.error || (schedule.data ? 'This activity is unavailable in the selected farm.' : 'Loading activity…')}</p>}
        {(schedule.error || fields.error) && <div className="ws-card" role="alert">{schedule.error || fields.error}
          {schedule.error && <Button onClick={schedule.reload}>Retry schedule</Button>}</div>}
        {!hasAvailable && <p className="planner-note">{kind === 'inventory' ? 'Add an inventory item to record a stock movement.' : 'Add or enable a resource before making assignments.'}</p>}
        {hasAvailable && kind !== 'inventory' && fields.fields?.length === 0 && <p className="planner-note">Add a field before making assignments.</p>}
        <div className="planner-toolbar resource-toolbar">
          <div className="planner-switch" aria-label="Resource view">
            <Button aria-pressed={!inHistory && view==='catalog'} onClick={() => changeView('catalog')}>{kind==='inventory'?'Consumable Stock':'Catalog'}</Button>
            {kind==='inventory' && <Button aria-pressed={!inHistory && view==='assets'} onClick={() => changeView('assets')}>Equipment Assets</Button>}
            <Button aria-pressed={inHistory} onClick={() => changeView('history')}>{historyLabel}</Button>
          </div>
          <div className="resource-filters">
            <Field label="Search" type="search" value={search} onChange={event => setSearch(event.target.value)}/>
            <Options label="Filter" name="filter" optional value={filter} onChange={setFilter}
              options={optionList(inHistory ? kind === 'inventory' ? {in:'Stock in',out:'Stock out'} : activityStatus :
                view==='assets'?Object.fromEntries(Object.keys(equipmentCategories).map(category=>[category,category])):qualifiers)}/>
          </div>
        </div>
        {!inHistory && view==='assets' ? <section className="ws-card resource-list" aria-label="Equipment Assets">
          {assets.data ? <ul>{assets.data.records.filter(item=>(!filter || item.details?.category===filter) &&
            matches(item.name,item.code,item.machineryType,String(item.details?.manufacturer ?? ''))).map(item=><li key={item.id}>
            <div><strong>{item.name}</strong><small>{item.code} · {item.machineryType}</small></div>
            <Button onClick={()=>setSelectedDetail(item)}>Details</Button>
          </li>)}</ul> : <PlanningFeedback label="Loading equipment assets" error={assets.error} retry={assets.reload}/>}
          {assets.data && !assets.data.records.length && <EmptyState title="No equipment assets"><Link to="/dashboard/equipment">Register equipment</Link></EmptyState>}
        </section> : <section className="ws-card resource-list" aria-label={inHistory ? historyLabel : 'Resource catalog'}>
          {!inHistory ? filtered.length ? <ul>{filtered.map(item => <li key={item.id}>
            <div><strong>{item.name}</strong><small>{item.code ?? (item.linked ? 'Linked account' : '')}</small>
              {kind === 'equipment' && <small>{item.machineryType} · {item.condition && conditions[item.condition]}</small>}
              {kind === 'workforce' && <small>{[item.designation,item.specialization,item.maskedCnic].filter(Boolean).join(' · ')}</small>}
              {kind === 'inventory' && <small>{item.category && categories[item.category]} · Minimum {item.minimumStock} {item.unit && units[item.unit]}</small>}
            </div>
            <div className="record-actions">
              {kind === 'inventory' ? <>
                <Badge>{item.stock} {item.unit && units[item.unit]} on hand</Badge>
                {lowStock(item) && <span className="planner-overdue"><Badge>Low stock</Badge></span>}
              </> : <>
                <Badge>{canAllocate(item) ? 'Available' : 'Unavailable'}</Badge>
                {item.maintenance && item.maintenance !== 'clear' && <Badge>{maintenance[item.maintenance]}</Badge>}
              </>}
              <Button disabled={!canStart || (kind !== 'inventory' && !canAllocate(item))} onClick={() => setAction({recordId:item.id})}>{kind === 'inventory' ? 'Move stock' : 'Assign'}</Button>
              {kind !== 'inventory' && <Button onClick={() => setSelectedDetail(item)}>Details</Button>}
              <Button onClick={() => setEditor(item)}>Edit</Button>
              {!item.linked && <Button className="record-danger-text" onClick={() => setRemoving({id:item.id,label:item.name})}>Delete</Button>}
            </div>
          </li>)}</ul> : <EmptyState title={records.length ? 'No matching resources' : 'No resources yet'} icon={<Boxes size={22}/>}>Use the controls above to {records.length ? 'adjust the search or filters' : 'add your first record'}.</EmptyState>
            : kind === 'inventory' ? movements.length ? <ul>{movements.map(item => <li key={item.id}>
              <div><strong>{item.name}</strong><small>{scheduleTime(item.occurredAt)}{item.activityKind && ' · ' + activityKinds[item.activityKind]}</small>
                {item.notes && <small>{item.notes}</small>}{item.supplier && <small>{item.supplier}{item.purchaseDate && ' · ' + item.purchaseDate}</small>}</div>
              <div className="record-actions"><Badge>{item.direction === 'in' ? '+' : '−'}{item.quantity} {item.unit}</Badge>
                {item.unitCost !== null && <span>{pkr(item.unitCost)} per unit</span>}</div>
            </li>)}</ul> : <EmptyState title="No matching stock movements">Stock movements and completed activity consumption appear here.</EmptyState>
            : bookings.length ? <ul>{bookings.map(item => <li key={item.id}>
              <div><strong>{item.resourceName}</strong><small>{item.fieldName}{item.activityKind && ' · ' + activityKinds[item.activityKind]}</small>
                <small>{scheduleTime(item.startsAt)} – {scheduleTime(item.endsAt)}</small>{item.duty && <small>{item.duty}</small>}</div>
              <div className="record-actions"><Badge>{activityStatus[item.status]}</Badge>
                <Button disabled={!ready} onClick={() => setAction({booking:item})}>Edit</Button>
                <Button className="record-danger-text" onClick={() => setRemoving({id:item.id,label:item.resourceName,booking:true})}>Delete</Button></div>
            </li>)}</ul> : <EmptyState title="No matching assignments">Assignments appear here once scheduled.</EmptyState>}
        </section>}
      </>}
    {editor && (fullWorker && editor !== 'new' && !privateWorker.data ?
      <Modal title="Edit worker" open onClose={()=>setEditor(undefined)}><PlanningFeedback label="Loading registration" error={privateWorker.error} retry={privateWorker.reload}/></Modal> :
      <CatalogEditor kind={kind} path={path} item={editor === 'new' ? undefined : editor} fullWorker={fullWorker} privateDetails={privateWorker.data}
        onClose={() => setEditor(undefined)} onSaved={() => saved('Resource saved.')}/>)}
    {selectedDetail && <Modal title={selectedDetail.name} open onClose={()=>setSelectedDetail(undefined)}>
      <div className="record-dialog"><p>{selectedDetail.code ?? 'Linked workforce account'} · {canAllocate(selectedDetail)?'Available':'Unavailable'}</p>
        {fullWorker && !privateWorker.data ? <PlanningFeedback label="Loading worker details" error={privateWorker.error} retry={privateWorker.reload}/> :
          <RegistrationDetails details={kind==='workforce'?(fullWorker?privateWorker.data:{designation:selectedDetail.designation ?? '',cnic:selectedDetail.maskedCnic ?? ''}):selectedDetail.details}/>}
        {kind==='workforce' && <p>{selectedDetail.phone} {selectedDetail.specialization}</p>}
        {kind!=='inventory' && <Button onClick={()=>{setEditor(selectedDetail);setSelectedDetail(undefined);}}>Edit record</Button>}
      </div>
    </Modal>}
    {action && (kind === 'inventory' ? <MovementEditor path={path + '/movements'} records={records} activities={schedule.data ?? []}
      activity={activity} recordId={action.recordId} onClose={() => setAction(undefined)} onSaved={() => {
        setView('history'); saved('Stock movement recorded.');
      }}/> : <BookingEditor kind={kind} path={path + '/bookings'} records={records} fields={fields.fields ?? []} activities={schedule.data ?? []}
      activity={activity} recordId={action.recordId} item={action.booking} onClose={() => setAction(undefined)} onSaved={() => {
        setView('history'); saved('Assignment saved.');
      }}/>)}
    {removing && <RecordDelete title={removing.booking ? 'Delete assignment' : 'Delete resource'}
      detail={removing.booking ? 'Remove the assignment for ' + removing.label + '?' : 'Delete ' + removing.label + '?'}
      onClose={() => setRemoving(undefined)} onDelete={async () => {
        await accountApi.delete(path + (removing.booking ? '/bookings/' : '/') + removing.id);
        saved('Record deleted.');
      }}/>}
    {notice && <Toast message={notice} onDismiss={() => setNotice('')}/>}
  </>;
}
