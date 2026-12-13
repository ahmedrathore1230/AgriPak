import {useState} from 'react';
import {useOutletContext} from 'react-router';
import {UsersRound} from 'lucide-react';
import {accountApi,messageFor} from '../auth/supabase';
import {usePlanning} from '../planning/planning-data';
import {Badge,Button,EmptyState,Modal,PageHeading,StatCard} from '../ui/workspace-ui';
import type {Workspace} from './workspace';

const roles={manager:'Farm Manager',accountant:'Accountant',supervisor:'Field Supervisor'};
const statuses={pending:'Pending Approval',approved:'Active',rejected:'Rejected',suspended:'Suspended'};
type Role=keyof typeof roles;
type Status=keyof typeof statuses;
type Account={id:string;name:string;email:string;registeredAt:string;status:Status;note?:string;
  memberships:{role:string;farmId:string}[];fieldIds:string[];emails:{id:string;kind:Status;status:string;attempts:number}[]};
type Team={accounts:Account[];fields:{id:string;farmId:string;name:string}[];audit:{id:string;target:string;action:string;at:string;previous:unknown;updated:unknown}[]};

export default function TeamPage(){
  const {farms}=useOutletContext<Workspace>();
  const team=usePlanning<Team>('/team');
  const [tab,setTab]=useState<'requests'|'members'>('requests');
  const [filter,setFilter]=useState('');
  const [query,setQuery]=useState('');
  const [editing,setEditing]=useState<Account>();
  const [role,setRole]=useState<Role>('manager');
  const [farmIds,setFarms]=useState<string[]>([]);
  const [fieldIds,setFields]=useState<string[]>([]);
  const [note,setNote]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const accounts=team.data?.accounts??[];
  const visible=accounts.filter(account=>(tab==='requests'?['pending','rejected']:['approved','suspended']).includes(account.status)
    &&(!filter||account.status===filter)&&[account.name,account.email].some(value=>value.toLowerCase().includes(query.trim().toLowerCase())));
  const toggle=(values:string[],id:string)=>values.includes(id)?values.filter(value=>value!==id):[...values,id];

  function review(account:Account){
    const current=account.memberships[0]?.role;
    setEditing(account);setRole(current&&Object.hasOwn(roles,current)?current as Role:'manager');
    setFarms(account.memberships.map(member=>member.farmId));setFields(account.fieldIds);setNote(account.note??'');setError('');
  }
  async function send(path:string,input?:object){
    setBusy(true);setError('');
    try {await accountApi.post(path,input);setEditing(undefined);team.reload();}
    catch(err){setError(messageFor(err));}
    finally {setBusy(false);}
  }
  function decide(action:string){
    if(!editing)return;
    const fields=team.data?.fields.filter(field=>fieldIds.includes(field.id)&&farmIds.includes(field.farmId)).map(field=>field.id)??[];
    void send('/team/'+editing.id+'/decision',{action,note,role,farmIds,fieldIds:role==='supervisor'?fields:[]});
  }

  return <div className="finance-stack">
    <PageHeading section="Administration" title="Team Management">Review registrations and manage farm access.</PageHeading>
    {team.error&&<p role="alert">{team.error} <Button onClick={team.reload}>Try again</Button></p>}
    {error&&!editing&&<p role="alert">{error}</p>}
    {team.data&&<>
      <div className="finance-grid">{Object.entries(statuses).map(([key,label])=><StatCard key={key} label={label} value={accounts.filter(account=>account.status===key).length} detail="Accounts" icon={<UsersRound size={20}/>}/>)}</div>
      <div className="planner-switch">
        <Button aria-pressed={tab==='requests'} onClick={()=>{setTab('requests');setFilter('');}}>Registration Requests</Button>
        <Button aria-pressed={tab==='members'} onClick={()=>{setTab('members');setFilter('');}}>Team Members</Button>
        <input aria-label="Search team" placeholder="Search name or email" value={query} onChange={event=>setQuery(event.target.value)}/>
        <select aria-label="Account status" value={filter} onChange={event=>setFilter(event.target.value)}>
          <option value="">All statuses</option>{Object.entries(statuses).filter(([key])=>(tab==='requests'?['pending','rejected']:['approved','suspended']).includes(key)).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select>
      </div>
      {!visible.length&&<EmptyState title="No matching accounts">Verified registrations and team members appear here.</EmptyState>}
      <div className="finance-grid">{visible.map(account=><article key={account.id} className="ws-card finance-card">
        <div className="ws-card-heading"><h2>{account.name}</h2><Badge>{statuses[account.status]}</Badge></div>
        <p style={{overflowWrap:'anywhere'}}>{account.email}</p>
        <p>Email verified · {new Date(account.registeredAt).toLocaleString('en-PK',{timeZone:'Asia/Karachi'})} PKT</p>
        {account.memberships.map(member=><p key={member.farmId}>{farms?.find(farm=>farm.id===member.farmId)?.name} · {roles[member.role as Role]??member.role}</p>)}
        <Button onClick={()=>review(account)}>{tab==='requests'?'Review':'Manage access'}</Button>
        {account.emails.map(mail=><p key={mail.id}>{statuses[mail.kind]} email · {mail.status==='sent'?'Accepted by provider':mail.status}
          {mail.status==='failed'&&mail.kind===account.status&&<Button disabled={busy} onClick={()=>void send('/team/email/'+mail.id+'/resend')}>Resend</Button>}</p>)}
      </article>)}</div>
      {tab==='members'&&<section className="ws-card"><h2>Audit history</h2>{team.data.audit.map(event=><details key={event.id}>
        <summary>{new Date(event.at).toLocaleString('en-PK',{timeZone:'Asia/Karachi'})} · {event.action} · {accounts.find(account=>account.id===event.target)?.name}</summary>
        <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify({previous:event.previous,updated:event.updated},null,2)}</pre>
      </details>)}</section>}
    </>}
    {editing&&<Modal open title={editing.name} onClose={()=>{if(!busy)setEditing(undefined);}}>
      <div className="finance-stack"><label>Role <select value={role} onChange={event=>setRole(event.target.value as Role)}>
        {Object.entries(roles).map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select></label>
      <fieldset><legend>Farm and field access</legend>{farms?.map(farm=><div key={farm.id}>
        <label><input type="checkbox" checked={farmIds.includes(farm.id)} onChange={()=>setFarms(toggle(farmIds,farm.id))}/> {farm.name}</label>
        {role==='supervisor'&&farmIds.includes(farm.id)&&team.data?.fields.filter(field=>field.farmId===farm.id).map(field=><div key={field.id}>
          <label><input type="checkbox" checked={fieldIds.includes(field.id)} onChange={()=>setFields(toggle(fieldIds,field.id))}/> {field.name}</label>
        </div>)}
      </div>)}</fieldset>
      <label>Decision note <textarea maxLength={500} value={note} onChange={event=>setNote(event.target.value)}/></label>
      {error&&<p role="alert">{error}</p>}
      <div className="record-actions">
        {['pending','rejected'].includes(editing.status)?<>
          <Button disabled={busy||!farmIds.length} onClick={()=>decide('approve')}>Approve</Button>
          {editing.status==='pending'&&<Button disabled={busy} onClick={()=>decide('reject')}>Reject</Button>}
        </>:<>
          <Button disabled={busy} onClick={()=>decide('edit')}>Save access</Button>
          <Button disabled={busy} onClick={()=>decide(editing.status==='approved'?'suspend':'restore')}>{editing.status==='approved'?'Suspend':'Restore'}</Button>
        </>}
      </div></div>
    </Modal>}
  </div>;
}
