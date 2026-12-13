import { useState } from 'react';
import { Link, useOutletContext } from 'react-router';
import { ArrowUpRight, LandPlot, Map, Plus } from 'lucide-react';
import { accountApi } from '../auth/supabase';
import { Badge, Button, DataTable, EmptyState, Modal, PageHeading, Skeleton, Toast } from '../ui/workspace-ui';
import type { Workspace } from '../pages/workspace';
import { FarmForm, FieldForm, RecordDelete } from './record-forms';
import { acres, canManage, fieldPath, useFarmFields } from './records';
import type { Farm, FieldInput, FieldRecord } from './records';
import './farm-workspace.css';

export function FarmManagement() {
  const { farms, farmError, reloadFarms, selectFarm } = useOutletContext<Workspace>();
  const [editor, setEditor] = useState<Farm | 'new'>();
  const [removing, setRemoving] = useState<Farm>();
  const [notice, setNotice] = useState('');
  return <>
    <div className="record-header">
      <PageHeading section="Land & operations" title="Farm Management">Manage the farms you can access and open their field records.</PageHeading>
      <Button className="ws-primary" onClick={() => setEditor('new')}><Plus size={17}/> Create farm</Button>
    </div>
    {farmError ? <div role="alert"><p>{farmError}</p><Button onClick={reloadFarms}>Try again</Button></div> : !farms ?
      <Skeleton label="Loading farm records"/> : !farms.length ? <div className="ws-card"><EmptyState title="No farm memberships" icon={<LandPlot/>}>Create a farm to start recording your fields.</EmptyState></div> :
      <section className="ws-card record-table">
        <DataTable label="Farm records" rows={farms} rowKey={farm => farm.id} columns={[
          { title: 'Farm', cell: farm => <strong>{farm.name}</strong> },
          { title: 'Location', cell: farm => [farm.district, farm.province].filter(Boolean).join(', ') || '—' },
          { title: 'Fields', cell: farm => farm.fieldCount ?? '—' },
          { title: 'Role', cell: farm => <Badge>{farm.role}</Badge> },
          { title: 'Actions', cell: farm => <div className="record-row-actions">
            <Link to="/dashboard/fields" onClick={() => selectFarm(farm.id)}>Open fields <ArrowUpRight size={15}/></Link>
            {canManage(farm.role) && <Button onClick={() => setEditor(farm)}>Edit</Button>}
            {farm.role === 'owner' && <Button className="record-danger-text" onClick={() => setRemoving(farm)}>Delete</Button>}
          </div> },
        ]}/>
      </section>}
    {editor && <FarmForm farm={editor === 'new' ? undefined : editor} onClose={() => setEditor(undefined)} onSave={async input => {
      if (editor === 'new') {
        const { data } = await accountApi.post<Farm>('/farms', input);
        selectFarm(data.id);
      } else await accountApi.patch('/farms/' + editor.id, input);
      setNotice(editor === 'new' ? 'Farm created.' : 'Farm updated.');
      setEditor(undefined);
      reloadFarms();
    }}/>}
    {removing && <RecordDelete title="Delete farm" detail={`Delete ${removing.name}? Farms with linked records cannot be deleted.`}
      onClose={() => setRemoving(undefined)} onDelete={async () => {
        await accountApi.delete('/farms/' + removing.id);
        setRemoving(undefined);
        setNotice('Farm deleted.');
        reloadFarms();
      }}/>}
    {notice && <Toast message={notice} onDismiss={() => setNotice('')}/>}
  </>;
}

export function FieldManagement() {
  const workspace = useOutletContext<Workspace>();
  if (!workspace.selected) return <><PageHeading section="Land & operations" title="Field Management"/>
    <FarmRequired workspace={workspace}/></>;
  return <FieldList key={workspace.selected.id} farm={workspace.selected} reloadFarms={workspace.reloadFarms}/>;
}

export function FarmRequired({ workspace }: { workspace: Workspace }) {
  if (workspace.farmError) return <div role="alert"><p>{workspace.farmError}</p><Button onClick={workspace.reloadFarms}>Try again</Button></div>;
  return !workspace.farms ? <Skeleton label="Loading farms"/> : <section className="ws-card">
    <EmptyState title="A farm is required"><Link className="ws-inline-link" to="/dashboard/farms">Go to Farm Management <ArrowUpRight size={16}/></Link></EmptyState>
  </section>;
}

function FieldList({ farm, reloadFarms }: { farm: Farm; reloadFarms: () => void }) {
  const { fields, error, accept, remove, retry } = useFarmFields(farm.id);
  const [editor, setEditor] = useState<FieldRecord | 'new'>();
  const [viewing, setViewing] = useState<FieldRecord>();
  const [removing, setRemoving] = useState<FieldRecord>();
  const [notice, setNotice] = useState('');
  const manage = canManage(farm.role);

  async function save(input: FieldInput) {
    if (!editor) return;
    const response = editor === 'new' ? await accountApi.post<FieldRecord>(fieldPath(farm.id), input) :
      await accountApi.patch<FieldRecord>(fieldPath(farm.id, editor.id), input);
    accept(response.data);
    reloadFarms();
    setEditor(undefined);
    setNotice('Field saved.');
  }

  return <>
    <div className="record-header">
      <PageHeading section={farm.name} title="Field Management">Review saved fields, measured area and soil notes.</PageHeading>
      <div className="record-actions">
        <Link className="ui-button" to="/dashboard/farm-vision"><Map size={17}/> Farm Vision</Link>
        {manage && <Button className="ws-primary" onClick={() => setEditor('new')}><Plus size={17}/> Add field</Button>}
      </div>
    </div>
    {error ? <div role="alert"><p>{error}</p><Button onClick={retry}>Try again</Button></div> : !fields ?
      <Skeleton label="Loading fields"/> : !fields.length ?
        <section className="ws-card"><EmptyState title="No fields on this farm">{manage ? 'Add a field here or draw its boundary in Farm Vision.' : 'Fields added to this farm will appear here.'}</EmptyState></section> :
        <section className="ws-card record-table"><DataTable label="Field records" rows={fields} rowKey={field => field.id} columns={[
          { title: 'Field', cell: field => <button className="record-link" onClick={() => setViewing(field)}>{field.name}</button> },
          { title: 'Area', cell: field => acres(field.areaHa) + ' ac' },
          { title: 'Boundary', cell: field => <Badge>{field.boundary ? 'Mapped' : 'Unmapped'}</Badge> },
          { title: 'Actions', cell: field => <div className="record-row-actions">
            <Link to={'/dashboard/farm-vision?field=' + field.id}>Open on map <ArrowUpRight size={15}/></Link>
            {manage && <Button onClick={() => setEditor(field)}>Edit</Button>}
            {manage && <Button className="record-danger-text" onClick={() => setRemoving(field)}>Delete</Button>}
          </div> },
        ]}/></section>}
    {viewing && <Modal title={viewing.name} open onClose={() => setViewing(undefined)}>
      <dl className="record-info"><div><dt>Area</dt><dd>{acres(viewing.areaHa)} ac</dd></div>
        <div><dt>Soil information</dt><dd>{viewing.soilNotes || 'No soil notes recorded.'}</dd></div></dl>
    </Modal>}
    {editor && <Modal title={editor === 'new' ? 'Add field' : 'Edit field'} open onClose={() => setEditor(undefined)}>
      <FieldForm field={editor === 'new' ? undefined : editor} onSave={save} onClose={() => setEditor(undefined)}/>
    </Modal>}
    {removing && <RecordDelete title="Delete field" detail={`Delete ${removing.name} and its saved boundary? Fields with linked records cannot be deleted.`}
      onClose={() => setRemoving(undefined)} onDelete={async () => {
        await accountApi.delete(fieldPath(farm.id, removing.id));
        remove(removing.id);
        reloadFarms();
        setRemoving(undefined);
        setNotice('Field deleted.');
      }}/>}
    {notice && <Toast message={notice} onDismiss={() => setNotice('')}/>}
  </>;
}
