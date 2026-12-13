import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, useOutletContext } from 'react-router';
import { CalendarDays } from 'lucide-react';
import { accountApi } from '../auth/supabase';
import { FarmRequired } from '../farms/farm-pages';
import { recordError } from '../farms/records';
import type { Farm } from '../farms/records';
import { Badge, Button, EmptyState, Modal, PageHeading, Skeleton } from '../ui/workspace-ui';
import type { Workspace } from '../pages/workspace';
import { activityKinds, activityStatus, isOverdue, scheduleTime } from './planning-data';
import type { Activity } from './planning-data';
import './planning.css';

export function PlanningFarm({ title, children }: { title: string; children: (farm: Farm) => ReactNode }) {
  const workspace = useOutletContext<Workspace>();
  if (workspace.selected) return children(workspace.selected);
  return <><PageHeading section="Farm planning" title={title}/><FarmRequired workspace={workspace}/></>;
}

export function PlanningFeedback({ label, error, retry }: {label:string;error?:string;retry:()=>void}) {
  return error ? <div className="ws-card" role="alert"><p>{error}</p><Button onClick={retry}>Try again</Button></div> : <Skeleton label={label}/>;
}

export function RecordEditor({ title, path, id, payload, children, onClose, onSaved }: {
  title: string; path: string; id?: string; payload: (data: FormData) => object; children: ReactNode;
  onClose: () => void; onSaved: () => void;
}) {
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const data = payload(new FormData(event.currentTarget));
      if (id) await accountApi.put(path + '/' + id, data);
      else await accountApi.post(path, data);
      onSaved();
    } catch (failure) {
      setError(recordError(failure));
      setBusy(false);
    }
  }

  return <Modal title={title} open onClose={onClose} preventClose={busy}>
    <form className="record-dialog" onSubmit={submit}>
      {children}
      {error && <p role="alert">{error}</p>}
      <div className="record-actions"><Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button className="ws-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save record'}</Button></div>
    </form>
  </Modal>;
}

export function Options({ label, name, options, value, onChange, optional = false }: {
  label: string; name: string; options: Array<{id:string; label:string}>; value?: string;
  onChange?: (value:string) => void; optional?: boolean;
}) {
  return <label className="ws-field">{label}<select name={name} aria-label={label} required={!optional}
    {...(onChange ? {value, onChange: (event: React.ChangeEvent<HTMLSelectElement>) => onChange(event.target.value)} : {defaultValue: value ?? ''})}>
    <option value="" disabled={!optional}>{optional ? 'None' : 'Choose ' + label.toLowerCase()}</option>
    {options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
  </select></label>;
}

export const optionList = (values: Record<string,string>) => Object.entries(values).map(([id,label]) => ({id,label}));

export function ActivityItems({ activities, empty, manage, onEdit, onRemove, onResources,onProgress }: {
  activities: Activity[]; empty: string; manage?: boolean; onEdit?: (item:Activity)=>void; onRemove?: (item:Activity)=>void;
  onResources?: (item: Activity) => void;
  onProgress?: (item:Activity,status:'in_progress'|'completed')=>void;
}) {
  if (!activities.length) return <EmptyState title={empty} icon={<CalendarDays size={23}/>}>Scheduled tasks appear here when available.</EmptyState>;
  return <ul className="planner-activities">{activities.map(item => <li key={item.id}>
    <div className="planner-activity-main">
      <strong>{activityKinds[item.kind]} <span>· {item.fieldName}</span></strong>
      <small>{scheduleTime(item.startsAt)} → {scheduleTime(item.endsAt)}{item.cropName && ' · ' + item.cropName}</small>
      {item.quantity !== null && <small>{item.quantity} {item.unit}</small>}
      {item.description && <p>{item.description}</p>}
    </div>
    <div className="record-actions">
      <span className={isOverdue(item) ? 'planner-overdue' : undefined}><Badge>{isOverdue(item) ? 'Overdue' : activityStatus[item.status]}</Badge></span>
      {onResources && <Button onClick={() => onResources(item)}>Resources</Button>}
      {onProgress&&item.status==='planned'&&<Button onClick={()=>onProgress(item,'in_progress')}>Start</Button>}
      {onProgress&&['planned','in_progress'].includes(item.status)&&<Button onClick={()=>onProgress(item,'completed')}>Complete</Button>}
      {manage && <><Button onClick={() => onEdit?.(item)}>Edit</Button><Button className="record-danger-text" onClick={() => onRemove?.(item)}>Delete</Button></>}
    </div>
  </li>)}</ul>;
}

export function ScheduleLink() {
  return <Link className="ws-inline-link" to="/dashboard/activity">Open scheduler</Link>;
}
