import { useState } from 'react';
import { Link } from 'react-router';
import { Plus, Sprout } from 'lucide-react';
import { accountApi } from '../auth/supabase';
import { canManage, useFarmFields } from '../farms/records';
import type { Farm } from '../farms/records';
import { RecordDelete } from '../farms/record-forms';
import { Badge, Button, DataTable, EmptyState, Field, PageHeading, Toast } from '../ui/workspace-ui';
import { Options, optionList, PlanningFarm, PlanningFeedback, RecordEditor } from './planning-ui';
import { dateLabel, farmUrl, seasonKinds, stages, usePlanning } from './planning-data';
import type { CropPlan, CropType, Cycle, Season } from './planning-data';

type Section = 'cycles' | 'seasons' | 'cropTypes';
type Selection = { section: 'cycles'; item?: Cycle } | { section: 'seasons'; item?: Season } | { section: 'cropTypes'; item?: CropType };
const sections = {
  cycles: { title:'Crop cycles', name:'crop cycle', endpoint:'crop-cycles' },
  seasons: { title:'Seasons', name:'season', endpoint:'seasons' },
  cropTypes: { title:'Crop types', name:'crop type', endpoint:'crop-types' },
};

export function CropsPage() {
  return <PlanningFarm title="Crops & Seasons">{farm => <CropRecords key={farm.id} farm={farm}/>}</PlanningFarm>;
}

function CropRecords({ farm }: { farm: Farm }) {
  const plan = usePlanning<CropPlan>(farmUrl(farm.id, 'crops'));
  const fieldList = useFarmFields(farm.id);
  const [section, setSection] = useState<Section>('cycles');
  const [editor, setEditor] = useState<Selection>();
  const [removing, setRemoving] = useState<Selection>();
  const [notice, setNotice] = useState('');
  const writable = canManage(farm.role);
  const current = sections[section];
  const data = plan.data;
  const canCreate = Boolean(data && (section !== 'cycles' || (fieldList.fields?.length && data.seasons.length && data.cropTypes.length)));

  function saved(message: string) {
    setEditor(undefined);
    setRemoving(undefined);
    setNotice(message);
    plan.reload();
  }

  function actions(selection: Selection) {
    return <div className="record-row-actions"><Button onClick={() => setEditor(selection)}>Edit</Button>
      <Button className="record-danger-text" onClick={() => setRemoving(selection)}>Delete</Button></div>;
  }

  return <>
    <div className="record-header planner-header">
      <PageHeading section={farm.name} title="Crops & Seasons">Plan field cycles from planting through harvest.</PageHeading>
      {writable && <Button className="ws-primary" disabled={!canCreate} onClick={() => setEditor({section})}><Plus size={17}/> Add {current.name}</Button>}
    </div>
    <nav className="planner-switch" aria-label="Crop records">
      {Object.entries(sections).map(([key,item]) => <Button key={key} aria-pressed={section === key} onClick={() => setSection(key as Section)}>{item.title}</Button>)}
    </nav>
    <section className="ws-card record-table planner-content">
      {!data ? <PlanningFeedback label="Loading crop plans" error={plan.error} retry={plan.reload}/> : !data[section].length ?
        <EmptyState title={'No ' + current.title.toLowerCase()} icon={<Sprout size={24}/>}>
          {section === 'cycles' && writable ? 'Add a field, a season and a crop type to plan your first cycle.' : 'Saved records for this farm will appear here.'}
        </EmptyState> :
        section === 'cycles' ? <DataTable label="Crop cycles" rows={data.cycles} rowKey={row => row.id} columns={[
          { title:'Crop', cell: row => <strong>{row.cropName}{row.variety && ' · ' + row.variety}</strong> },
          { title:'Field', cell: row => <Link className="ws-inline-link" to={'/dashboard/farm-vision?field=' + row.fieldId}>{row.fieldName}</Link> },
          { title:'Season', cell: row => row.seasonName },
          { title:'Planting', cell: row => dateLabel(row.startsOn) },
          { title:'Expected harvest', cell: row => dateLabel(row.endsOn) },
          { title:'Stage', cell: row => <Badge>{stages[row.stage]}</Badge> },
          ...(writable ? [{title:'Actions',cell:(row:Cycle) => actions({section:'cycles',item:row})}] : []),
        ]}/> : section === 'seasons' ? <DataTable label="Growing seasons" rows={data.seasons} rowKey={row => row.id} columns={[
          {title:'Season',cell:row => <strong>{row.name}</strong>}, {title:'Type',cell:row => <Badge>{seasonKinds[row.kind]}</Badge>},
          {title:'Starts',cell:row => dateLabel(row.startsOn)}, {title:'Ends',cell:row => dateLabel(row.endsOn)},
          ...(writable ? [{title:'Actions',cell:(row:Season) => actions({section:'seasons',item:row})}] : []),
        ]}/> : <DataTable label="Crop types" rows={data.cropTypes} rowKey={row => row.id} columns={[
          {title:'Crop',cell:row => <strong>{row.name}</strong>}, {title:'Code',cell:row => row.code},
          {title:'Catalog',cell:row => <Badge>{row.shared ? 'Shared' : 'This farm'}</Badge>},
          ...(writable ? [{title:'Actions',cell:(row:CropType) => row.shared ? '—' : actions({section:'cropTypes',item:row})}] : []),
        ]}/>}
    </section>
    {writable && section === 'cycles' && data && !canCreate && <p className="planner-note">
      {fieldList.error ? fieldList.error : !fieldList.fields ? 'Loading fields…' : !fieldList.fields.length ?
        <Link className="ws-inline-link" to="/dashboard/fields">Add a field first</Link> : 'Add a season and a crop type before scheduling a cycle.'}
    </p>}
    {editor && data && <CropEditor editor={editor} farm={farm} data={data} fields={fieldList.fields ?? []}
      onClose={() => setEditor(undefined)} onSaved={() => saved('Record saved.')}/>}
    {removing?.item && <RecordDelete title={'Delete ' + sections[removing.section].name}
      detail="Delete this record? Records connected to other farm operations cannot be deleted."
      onClose={() => setRemoving(undefined)} onDelete={async () => {
        await accountApi.delete(farmUrl(farm.id, sections[removing.section].endpoint) + '/' + removing.item!.id);
        saved('Record deleted.');
      }}/>}
    {notice && <Toast message={notice} onDismiss={() => setNotice('')}/>}
  </>;
}

function CropEditor({ editor, farm, data, fields, onClose, onSaved }: {
  editor: Selection; farm: Farm; data: CropPlan; fields: Array<{id:string;name:string}>;
  onClose:()=>void; onSaved:()=>void;
}) {
  const state = sections[editor.section];
  const common = { title: (editor.item ? 'Edit ' : 'Add ') + state.name, id:editor.item?.id, path:farmUrl(farm.id,state.endpoint),onClose,onSaved };
  if (editor.section === 'cropTypes') return <RecordEditor {...common} payload={input => Object.fromEntries(input)}>
    <Field name="name" label="Crop name" maxLength={100} required defaultValue={editor.item?.name}/>
    {editor.item && <Field label="Crop code" value={editor.item.code} readOnly/>}
  </RecordEditor>;
  if (editor.section === 'seasons') return <RecordEditor {...common} payload={input => Object.fromEntries(input)}>
    <Field name="name" label="Season name" placeholder="Rabi 2026–27" maxLength={120} required defaultValue={editor.item?.name}/>
    <Options label="Season type" name="kind" options={optionList(seasonKinds)} value={editor.item?.kind}/>
    <div className="planner-form-pair"><Field name="startsOn" label="Start date" type="date" required defaultValue={editor.item?.startsOn}/>
      <Field name="endsOn" label="End date" type="date" required defaultValue={editor.item?.endsOn}/></div>
  </RecordEditor>;
  return <RecordEditor {...common} payload={input => ({...Object.fromEntries(input),variety:String(input.get('variety')).trim() || null})}>
    <Options label="Field" name="fieldId" options={fields.map(item => ({id:item.id,label:item.name}))} value={editor.item?.fieldId}/>
    <Options label="Crop type" name="cropTypeId" options={data.cropTypes.map(item => ({id:item.id,label:item.name + (item.shared ? ' · shared' : '')}))} value={editor.item?.cropTypeId}/>
    <Options label="Season" name="seasonId" options={data.seasons.map(item => ({id:item.id,label:item.name}))} value={editor.item?.seasonId}/>
    <Field name="variety" label="Variety (optional)" maxLength={120} defaultValue={editor.item?.variety ?? ''}/>
    <div className="planner-form-pair"><Field name="startsOn" label="Planting date" type="date" required defaultValue={editor.item?.startsOn}/>
      <Field name="endsOn" label="Expected harvest" type="date" required defaultValue={editor.item?.endsOn}/></div>
    <Options label="Lifecycle stage" name="stage" options={optionList(stages)} value={editor.item?.stage ?? 'planned'}/>
  </RecordEditor>;
}
