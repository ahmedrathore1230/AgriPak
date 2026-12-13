import { useState } from 'react';
import type { FormEvent } from 'react';
import type { Polygon } from 'geojson';
import { area } from '@turf/area';
import { Button, Field, Modal } from '../ui/workspace-ui';
import { acres, recordError } from './records';
import type { Farm, FieldInput, FieldRecord } from './records';

export function RecordDelete({ title, detail, onClose, onDelete }: {
  title: string; detail: string; onClose: () => void; onDelete: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <Modal title={title} open onClose={onClose} preventClose={busy}>
    <div className="record-dialog"><p>{detail}</p>{error && <p role="alert">{error}</p>}
      <div className="record-actions"><Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button className="record-danger" disabled={busy} onClick={async () => {
          setBusy(true);
          setError('');
          try { await onDelete(); } catch (failure) { setError(recordError(failure)); setBusy(false); }
        }}>{busy ? 'Deleting…' : 'Confirm deletion'}</Button></div></div>
  </Modal>;
}

export function FarmForm({ farm, onSave, onClose }: {
  farm?: Farm; onSave: (input: { name: string; district: string; province: string }) => Promise<void>; onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const details = new FormData(event.currentTarget);
    const input = { name: String(details.get('name')).trim(), district: String(details.get('district')).trim(), province: String(details.get('province')).trim() };
    if (Object.values(input).some(value => !value)) { setError('Enter a farm name, district and province.'); return; }
    setBusy(true);
    setError('');
    try { await onSave(input); } catch (failure) { setError(recordError(failure)); setBusy(false); }
  }
  return <Modal title={farm ? 'Edit farm' : 'Create farm'} open onClose={onClose} preventClose={busy}>
    <form className="record-dialog" onSubmit={submit}>
      <Field label="Farm name" name="name" defaultValue={farm?.name} required maxLength={120}/>
      <Field label="District" name="district" defaultValue={farm?.district} required maxLength={100}/>
      <Field label="Province" name="province" defaultValue={farm?.province} required maxLength={100}/>
      {error && <p role="alert">{error}</p>}
      <div className="record-actions"><Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="submit" className="ws-primary" disabled={busy}>{busy ? 'Saving…' : 'Save farm'}</Button></div>
    </form>
  </Modal>;
}

export function FieldForm({ field, draft, needsOutline = false, saveBlocked = false, onSave, onClose }: {
  field?: FieldRecord; draft?: Polygon | null; needsOutline?: boolean; saveBlocked?: boolean;
  onSave: (input: FieldInput) => Promise<void>; onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [manualArea, setManualArea] = useState(String(field?.areaHa ?? ''));
  const boundary = draft === undefined ? field?.boundary : draft;
  const areaHa = draft ? area(draft) / 10000 : boundary ? field?.areaHa : Number(manualArea);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || saveBlocked || (needsOutline && !draft)) return;
    const data = new FormData(event.currentTarget);
    const name = String(data.get('name')).trim();
    if (!name || !areaHa) { setError('Enter a field name and a positive area.'); return; }
    const input: FieldInput = { name, soilNotes: String(data.get('soilNotes') ?? '').trim() || null };
    if (draft !== undefined) input.boundary = draft;
    if (!boundary) input.areaHa = areaHa;
    setBusy(true);
    setError('');
    try { await onSave(input); } catch (failure) { setError(recordError(failure)); }
    finally { setBusy(false); }
  }
  return <form className="record-dialog" onSubmit={submit}>
    <Field label="Field name" name="name" defaultValue={field?.name} required maxLength={120}/>
    <label className="ws-field">Soil information<textarea name="soilNotes" rows={3} maxLength={500} defaultValue={field?.soilNotes ?? ''}/></label>
    {boundary ? <p className="record-area"><strong>{acres(areaHa ?? 0)} ac</strong><span>Calculated from the field boundary</span></p>
      : !needsOutline && <Field label="Area (hectares)" name="areaHa" type="number" required min="0.0001" max="99999999.9999"
          step="0.0001" value={manualArea} onChange={event => setManualArea(event.target.value)}/>}
    {error && <p role="alert">{error}</p>}
    <div className="record-actions"><Button onClick={onClose} disabled={busy}>Cancel</Button>
      <Button className="ws-primary" type="submit" disabled={busy || saveBlocked || (needsOutline && !draft)}>{busy ? 'Saving…' : 'Save field'}</Button></div>
  </form>;
}
