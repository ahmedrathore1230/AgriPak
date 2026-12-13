import { useEffect, useState } from 'react';
import type { Polygon } from 'geojson';
import { Link, useOutletContext, useSearchParams } from 'react-router';
import { ArrowUpRight, Crosshair, Layers3, Pencil, Pentagon, Plus, X } from 'lucide-react';
import { accountApi } from '../auth/supabase';
import type { Workspace } from '../pages/workspace';
import { Badge, Button, EmptyState, PageHeading, Skeleton, Toast } from '../ui/workspace-ui';
import { FieldForm, RecordDelete } from './record-forms';
import { acres, canManage, fieldPath, useFarmFields } from './records';
import type { Farm, FieldInput, FieldRecord } from './records';
import type { BoundaryEdit } from './boundary-editor';
import { VisionMap } from './vision-map';
import { useOccupancy, useOverlap } from './occupancy';
import type { OccupancyClaim, ViewBounds } from './occupancy';
import { cropColor, stages, useOperations } from '../planning/planning-data';
import { ActivityItems, ScheduleLink } from '../planning/planning-ui';
import './farm-workspace.css';

type Editor = { action: 'draw' | 'edit' | 'remove'; field?: FieldRecord; session: BoundaryEdit | null };

export default function FarmVision() {
  const workspace = useOutletContext<Workspace>();
  return <FarmMap farm={workspace.selected} reloadFarms={workspace.reloadFarms}/>;
}

function FarmMap({ farm, reloadFarms }: { farm?: Farm; reloadFarms: () => void }) {
  const [search, setSearch] = useSearchParams();
  const { fields, error, accept, remove, retry } = useFarmFields(farm?.id);
  const [editor, setEditor] = useState<Editor>();
  const [draft, setDraft] = useState<Polygon | null>(null);
  const [editorError, setEditorError] = useState('');
  const [deleting, setDeleting] = useState<FieldRecord>();
  const [notice, setNotice] = useState('');
  const [mapReady, setMapReady] = useState(false);
  const [sketch, setSketch] = useState<Polygon | null>(null);
  const [bounds, setBounds] = useState<ViewBounds | null>(null);
  const [claim, setClaim] = useState<Pick<OccupancyClaim, 'farmName' | 'status'>>();
  const [revision, setRevision] = useState(0);
  const selected = fields?.find(field => field.id === search.get('field'));
  const operations = useOperations(farm?.id);
  const activeCrops = operations.data?.activeCrops;
  const selectedCrop = activeCrops?.find(crop => crop.fieldId === selected?.id);
  const manage = !!farm && canManage(farm.role);
  const occupancy = useOccupancy(bounds, farm?.id, revision);
  const preview = useOverlap(editor?.session ? farm?.id : undefined, editor?.field?.id, editor?.session ? draft ?? sketch : null, revision);
  const needsReview = selected?.boundary && occupancy.claims.some(item => item.selectedFarm && item.status === 'review'
    && JSON.stringify(item.boundary.coordinates) === JSON.stringify(selected.boundary?.coordinates));
  const conflictingNames = [...new Set(preview.conflicts.map(item => item.farmName))];

  useEffect(() => { setEditor(undefined); setDeleting(undefined); setDraft(null); setSketch(null); setClaim(undefined); }, [farm?.id]);
  const refreshOccupancy = () => setRevision(value => value + 1);

  function pick(id?: string) {
    setClaim(undefined);
    setSearch(id ? { field: id } : {}, { replace: true, preventScrollReset: true });
  }

  function begin(action: Editor['action'], field?: FieldRecord) {
    const shape = action === 'edit' && field?.boundary?.type === 'Polygon' ? field.boundary : undefined;
    setDraft(shape ?? null);
    setSketch(null);
    setEditorError('');
    setEditor({ action, field, session: action === 'remove' ? null : { shape } });
  }

  async function save(input: FieldInput) {
    if (!editor || !farm) return;
    const response = await (editor.field
      ? accountApi.patch<FieldRecord>(fieldPath(farm.id, editor.field.id), input)
      : accountApi.post<FieldRecord>(fieldPath(farm.id), input)).catch(error => {
        refreshOccupancy();
        throw error;
      });
    accept(response.data);
    reloadFarms();
    pick(response.data.id);
    setEditor(undefined);
    refreshOccupancy();
    setNotice(editor.action === 'remove' ? 'Boundary removed.' : 'Field boundary saved.');
  }

  return <div className="vision-page">
    <div className="record-header vision-header">
      <PageHeading section={farm?.name ?? 'Spatial workspace'} title="Farm Vision">Explore AgriPak registration claims and measure your fields. Claims do not establish legal ownership.</PageHeading>
      <div className="record-actions">
        <Link className="ui-button" to="/dashboard/fields">Field Management <ArrowUpRight size={16}/></Link>
        {manage && <Button className="ws-primary" disabled={!!editor || !mapReady || !fields || !!error} onClick={() => begin('draw')}><Plus size={17}/> Draw field</Button>}
      </div>
    </div>
    <div className="vision-grid">
      <VisionMap fields={fields} selected={selected} edit={editor?.session ?? null} onPick={pick}
        onDraft={setDraft} onSketch={setSketch} onError={setEditorError} onReady={setMapReady}
        activeCrops={activeCrops}
        claims={occupancy.claims} overlaps={preview.conflicts} onBounds={setBounds}
        onClaim={item => { pick(); setClaim(item); }}/>
      <aside className="vision-panel" aria-label="Field details">
        {occupancy.error && <p role="status" className="vision-hint">Nearby registrations could not be refreshed. <Button onClick={refreshOccupancy}>Retry</Button></p>}
        {occupancy.truncated && <p className="vision-hint">Zoom in to see more nearby registrations.</p>}
        {editor ? <>
          <div className="vision-panel-title"><Pentagon size={19}/><h2>{editor.action === 'remove' ? 'Remove boundary' : editor.field ? 'Edit boundary' : 'Draw a field'}</h2></div>
          {editorError && <p role="alert">{editorError}</p>}
          {conflictingNames.length > 0 && <p className="vision-conflict" role="alert">This outline overlaps land registered by {conflictingNames.join(', ')}.</p>}
          {draft && preview.error && <p role="alert">{preview.error} <Button onClick={refreshOccupancy}>Check again</Button></p>}
          {draft && preview.pending && <p role="status">Checking nearby registrations…</p>}
          <p className="vision-hint">{editor.action === 'remove' ? 'The field and its notes stay saved. Confirm its manual area below.' : draft ?
            'Drag a corner or midpoint to refine the outline. Save when the area is correct.' :
            'Click or tap each corner, then return to the first point to close the outline.'}</p>
          {draft || editor.action === 'remove' ?
            <FieldForm field={editor.field} draft={draft} needsOutline={editor.action !== 'remove'}
              saveBlocked={!!editor.session && (preview.pending || !!preview.error || preview.conflicts.length > 0)}
              onSave={save} onClose={() => setEditor(undefined)}/> :
            <Button onClick={() => setEditor(undefined)}>Cancel drawing</Button>}
        </> : <>
          <div className="vision-panel-title"><Layers3 size={19}/><h2>Saved fields</h2>{fields && <Badge>{fields.length}</Badge>}</div>
          {!farm ? <p className="vision-hint">Select or <Link to="/dashboard/farms" className="ws-inline-link">create a farm</Link> to manage your own claims.</p> :
            error ? <div role="alert"><p>{error}</p><Button onClick={retry}>Try again</Button></div> : !fields ?
            <Skeleton label="Loading field boundaries"/> : !fields.length ?
            <EmptyState title="No saved fields" icon={<Pentagon/>}>{manage ? 'Draw a field or add a record in Field Management.' : 'Field boundaries will appear when your farm team adds them.'}</EmptyState> :
            <ul className="vision-fields">{fields.map(field => <li key={field.id}>
              <button aria-pressed={selected?.id === field.id} onClick={() => pick(field.id)}>
                <span><Pentagon size={16}/><strong>{field.name}</strong></span>
                <small>{acres(field.areaHa)} ac{!field.boundary && ' · Unmapped'}
                  {activeCrops?.find(crop => crop.fieldId === field.id)?.cropName && ' · ' + activeCrops.find(crop => crop.fieldId === field.id)?.cropName}</small>
              </button>
            </li>)}</ul>}
          {claim && <section className="vision-details" aria-label="Registration details">
            <div className="vision-panel-title"><Crosshair size={18}/><h2>{claim.farmName}</h2>
              <Button aria-label="Close registration details" onClick={() => setClaim(undefined)}><X size={16}/></Button></div>
            <p>{claim.status === 'review' ? 'Registered claim · overlap requires review' : 'Registered claim · read-only'}</p>
          </section>}
          {selected && <section className="vision-details" aria-label={selected.name + ' details'}>
            <div className="vision-panel-title"><Crosshair size={18}/><h2>{selected.name}</h2>
              <Button aria-label="Close field details" onClick={() => pick()}><X size={16}/></Button></div>
            <dl className="record-info"><div><dt>Area</dt><dd>{acres(selected.areaHa)} ac</dd></div>
              <div><dt>Soil information</dt><dd>{selected.soilNotes || 'No soil notes recorded.'}</dd></div>
              <div><dt>Boundary</dt><dd>{selected.boundary ? 'Mapped' : 'Unmapped'}</dd></div>
              <div><dt>Active crop</dt><dd>{selectedCrop ? <>
                <i className="planner-crop-key" style={{ backgroundColor: cropColor(selectedCrop.cropCode) }}/>
                {selectedCrop.cropName} · {stages[selectedCrop.stage]}</> : operations.data ? 'None recorded' : operations.error ? 'Unavailable' : 'Loading…'}</dd></div></dl>
            {needsReview && <p className="vision-conflict" role="status">This saved claim overlaps another registration and needs authorized review.</p>}
            {manage && <div className="vision-edit-actions">
              <Button disabled={!mapReady} onClick={() => begin(selected.boundary?.type === 'Polygon' ? 'edit' : 'draw', selected)}>
                <Pencil size={15}/>{selected.boundary?.type === 'Polygon' ? 'Edit boundary' : selected.boundary ? 'Replace boundary' : 'Draw boundary'}</Button>
              {selected.boundary && <Button onClick={() => begin('remove', selected)}>Remove boundary</Button>}
              <Button className="record-danger-text" onClick={() => setDeleting(selected)}>Delete field</Button>
            </div>}
            {farm?.role !== 'viewer' && operations.data && <div className="vision-schedule">
              <div className="ws-card-heading"><h2>Upcoming activities</h2><ScheduleLink/></div>
              <ActivityItems activities={operations.data.upcoming.filter(item => item.fieldId === selected.id).slice(0,3)} empty="No upcoming field activities"/>
            </div>}
          </section>}
        </>}
      </aside>
    </div>
    {deleting && farm && <RecordDelete title="Delete field" detail={`Delete ${deleting.name} and its saved boundary? Fields with linked records cannot be deleted.`}
      onClose={() => setDeleting(undefined)} onDelete={async () => {
        await accountApi.delete(fieldPath(farm.id, deleting.id));
        remove(deleting.id);
        pick();
        setDeleting(undefined);
        reloadFarms();
        refreshOccupancy();
        setNotice('Field deleted.');
      }}/>}
    {notice && <Toast message={notice} onDismiss={() => setNotice('')}/>}
  </div>;
}
