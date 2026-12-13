import { lazy, Suspense, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation, useOutletContext, useParams } from 'react-router';
import { ArrowRight, ChevronDown, ChevronsLeft, ChevronsRight, LandPlot, Menu, ShieldCheck, Sprout, UserRound } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import axios from 'axios';
import { accountApi, logout, messageFor } from '../auth/supabase';
import { useSession } from '../auth/session';
import { Brand } from '../ui/brand';
import { Badge, Button, DataTable, EmptyState, Field, Modal, PageHeading, Skeleton, StatCard, Toast } from '../ui/workspace-ui';
import { modules, sidebarLinks } from './workspace-modules';
import type { Farm } from '../farms/records';
import { farmUrl, useOperations, usePlanning } from '../planning/planning-data';
import type { ResourceSummary } from '../resources/resource-data';
import { ActivityItems, PlanningFeedback, ScheduleLink } from '../planning/planning-ui';
import { NotificationBell } from '../weather/notification-bell';
import { CopilotProvider } from '../copilot/chat-state';
import './workspace.css';

const FloatingCopilot = lazy(()=>import('../copilot/copilot-views').then(module=>({default:module.FloatingCopilot})));

interface Profile { id: string; email: string; displayName: string; status?:string; owner?:boolean; managed?:boolean; signInRequired?:boolean }
export interface Workspace {
  profile: Profile;
  setProfile: (value: Profile) => void;
  farms: Farm[] | null;
  selected: Farm | undefined;
  farmError: string;
  reloadFarms: () => void;
  selectFarm: (id: string) => void;
}

export function ProtectedRoute() {
  const { session, loading } = useSession();
  const location = useLocation();
  if (loading) return <main className="ws-gate"><Skeleton label="Restoring session"/></main>;
  if (!session) return <Navigate to="/login" state={{ returnTo: location.pathname + location.search }} replace />;
  return <WorkspaceGate key={session.user.id}/>;
}

function WorkspaceGate() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState('');
  const [denied, setDenied] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [waiting,setWaiting]=useState(false);
  useEffect(() => {
    const abort = new AbortController();
    void accountApi.get<Profile>('/auth/me', { signal: abort.signal }).then(({ data }) => {
      setProfile(data);
      if(data.signInRequired||data.status&&data.status!=='approved')setWaiting(true);
    }).catch(err => {
      if (abort.signal.aborted) return;
      if (axios.isAxiosError(err) && err.response?.status === 403) setDenied(true);
      else setError(messageFor(err));
    });
    return () => abort.abort();
  }, [attempt]);
  if (denied) return <Navigate to="/unauthorized" replace/>;
  if(profile&&waiting) {
    const status=profile.status??'pending';
    const messages:Record<string,string>={pending:'Your email is verified. The owner will review your registration and assign access.',approved:'Your access is ready. Sign out and sign in again to open your workspace.',rejected:'Your registration was declined. Contact the AgriPak administrator if you have questions.',suspended:'Access is suspended. Contact the AgriPak administrator.'};
    return <main className="ws-gate"><section className="ws-card">
      <Brand/><h1>{({pending:'Pending Approval',approved:'Access approved',rejected:'Registration declined',suspended:'Account suspended'} as Record<string,string>)[status]}</h1>
      <p>{messages[status]}</p>{error&&<p role="alert">{error}</p>}
      <div className="record-actions"><Button onClick={()=>{setError('');setAttempt(value=>value+1);}}>Check Status</Button>
      <Button onClick={()=>void logout().catch(err=>setError(messageFor(err)))}>Sign Out</Button></div>
    </section></main>;
  }
  if (profile) return <WorkspaceShell profile={profile} setProfile={setProfile}/>;
  return <main className="ws-gate"><Brand/>
    {error ? <div role="alert"><p>{error}</p><Button onClick={() => { setError(''); setAttempt(n => n + 1); }}>Try again</Button>
      <Button onClick={() => void logout().catch(err => setError(messageFor(err)))}>Sign out</Button></div>
      : <Skeleton label="Loading profile"/>}
  </main>;
}

function NavigationList({ close,links }: { close?: () => void;links:typeof sidebarLinks }) {
  return <nav className="ws-navigation" aria-label="Workspace navigation">
    {links.map(({ title, to, icon: Icon, end }) =>
      <NavLink key={to} to={to} end={end} aria-label={title} title={title} onClick={close}><Icon size={19} aria-hidden="true"/><span>{title}</span></NavLink>)}
  </nav>;
}

function WorkspaceShell({ profile, setProfile }: Pick<Workspace, 'profile' | 'setProfile'>) {
  const [farms, setFarms] = useState<Farm[] | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [farmError, setFarmError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [logoutError, setLogoutError] = useState('');
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const { pathname } = useLocation();
  const reduced = useReducedMotion();
  const title = sidebarLinks.find(item => item.to === pathname)?.title ?? 'Workspace';
  const selected = farms?.find(farm => farm.id === selectedId) ?? farms?.[0];
  const rolePaths:Record<string,string[]> = {
    manager:['fields','farm-vision','crops','activity','requests','equipment','workforce','inventory','harvest','weather','ai'],
    accountant:['requests','harvest','finances','ai'],
    supervisor:['fields','farm-vision','crops','activity','requests','harvest','weather','ai'],
    worker:['fields','farm-vision','crops','activity','requests','harvest','weather','ai'],
    viewer:['fields','farm-vision','crops','harvest','weather','ai'],
  };
  const links=sidebarLinks.filter(({to})=>{
    if(to==='/dashboard/team')return !!profile.managed&&!!profile.owner;
    return !profile.managed||profile.owner||to==='/profile'||to==='/dashboard'||
      rolePaths[selected?.role??'']?.includes(to.split('/')[2]);
  });
  const initials = profile.displayName.trim().split(/\s+/).slice(0, 2).map(part => [...part][0]).join('').toUpperCase();

  useEffect(() => {
    const abort = new AbortController();
    void accountApi.get<Farm[]>('/farms', { signal: abort.signal }).then(({ data }) => setFarms(data)).catch(err => {
      if (!abort.signal.aborted) setFarmError(messageFor(err));
    });
    return () => abort.abort();
  }, [attempt]);

  function reloadFarms() {
    setFarmError('');
    setAttempt(current => current + 1);
  }

  const page=pathname.split('/')[2] || 'overview';
  return <CopilotProvider farmId={selected?.id} page={page}><div className={`workspace ${collapsed ? 'ws-collapsed' : ''}${pathname === '/dashboard/ai' ? ' ws-ai-route' : ''}`}>
    <a className="skip-link" href="#workspace-main">Skip to workspace content</a>
    <aside className="ws-sidebar"><div><Brand compact={collapsed}/></div><NavigationList links={links}/>
      <Button className="ws-collapse" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
        {collapsed ? <ChevronsRight size={20}/> : <><ChevronsLeft size={20}/> Collapse sidebar</>}
      </Button>
    </aside>
    <div className="ws-body">
      <header className="ws-top">
        <div className="ws-top-title"><Button className="ws-menu" aria-label="Open workspace navigation" onClick={() => setDrawer(true)}><Menu size={22}/></Button><span>{title}</span></div>
        <div className="ws-top-actions">
          <label className="ws-select"><LandPlot size={16} aria-hidden="true"/><span className="sr-only">Select farm</span>
            <select title={selected?.name} disabled={!farms?.length} value={selected?.id ?? ''} onChange={event => setSelectedId(event.target.value)}>
              {!farms?.length && <option value="">{farmError ? 'Farms unavailable' : farms ? 'No farms available' : 'Loading farms'}</option>}
              {farms?.map(farm => <option key={farm.id} value={farm.id}>{farm.name}</option>)}
            </select><ChevronDown size={14} aria-hidden="true"/>
          </label>
          <NotificationBell selectFarm={setSelectedId}/>
          <details className="ws-profile-menu">
            <summary aria-label="User profile menu"><span className="ws-avatar">{initials}</span><ChevronDown size={14} aria-hidden="true"/></summary>
            <div><span>{profile.displayName}</span><Link to="/profile" onClick={event => event.currentTarget.closest('details')?.removeAttribute('open')}>Profile & settings</Link>
              <Button onClick={() => void logout().catch(err => setLogoutError(messageFor(err)))}>Sign out</Button></div>
          </details>
        </div>
      </header>
      <main id="workspace-main" className="ws-main" tabIndex={-1}>
        {logoutError && <p className="ws-error" role="alert">{logoutError}</p>}
        <motion.div key={pathname} initial={reduced ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduced ? 0 : .21 }}>
          {profile.managed&&!links.some(link=>link.to===pathname)
            ? <EmptyState title={farms?'Access restricted':'Checking farm access'}>Select an assigned farm and an available workspace page.</EmptyState>
            : <Outlet context={{ profile, setProfile, farms, selected, farmError, reloadFarms, selectFarm: setSelectedId } satisfies Workspace}/>}
        </motion.div>
      </main>
    </div>
    <Modal title="Workspace navigation" open={drawer} onClose={() => setDrawer(false)}><NavigationList links={links} close={() => setDrawer(false)}/></Modal>
    {pathname.startsWith('/dashboard')&&page!=='ai'&&<Suspense fallback={null}><FloatingCopilot page={page} pageTitle={title} farm={selected?.name}/></Suspense>}
  </div></CopilotProvider>;
}

function FarmMemberships() {
  const { farms, farmError, reloadFarms } = useOutletContext<Workspace>();
  if (farmError) return <div role="alert"><p>{farmError}</p><Button onClick={reloadFarms}>Try again</Button></div>;
  if (!farms) return <Skeleton label="Loading farm memberships"/>;
  if (!farms.length) return <EmptyState title="No farm memberships">You have no farm memberships yet.</EmptyState>;
  return <DataTable rows={farms} rowKey={row => row.id} label="Farm memberships" columns={[
    { title: 'Farm', cell: farm => farm.name },
    { title: 'Location', cell: farm => [farm.district, farm.province].filter(Boolean).join(', ') || '—' },
    { title: 'Role', cell: farm => <Badge>{farm.role}</Badge> },
  ]}/>;
}

export function Dashboard() {
  const {profile,selected,farms}=useOutletContext<Workspace>();
  if(profile.managed&&selected?.role==='accountant')return <Navigate to="/dashboard/finances" replace/>;
  if(profile.managed&&selected?.role==='supervisor')return <><PageHeading section="Overview" title="Assigned fields">{selected.name}</PageHeading>
    <StatCard label="Assigned fields" value={selected.fieldCount??0} detail={selected.name} icon={<LandPlot size={20}/>}/><Link to="/dashboard/fields">View assigned fields</Link></>;
  if(profile.managed&&!profile.owner&&!farms?.length)return <EmptyState title="No farm access">Your owner can assign access in Team Management.</EmptyState>;
  return <OperationsDashboard/>;
}

function OperationsDashboard() {
  const { profile, farms, selected } = useOutletContext<Workspace>();
  const operations = useOperations(selected?.id);
  const resources = usePlanning<ResourceSummary>(selected ? farmUrl(selected.id,'resources/summary') : undefined);
  const fieldCount = farms?.every(farm => typeof farm.fieldCount === 'number')
    ? farms.reduce((total, farm) => total + (farm.fieldCount ?? 0), 0) : undefined;
  return <>
    <section className="ws-banner"><PageHeading section="Overview" title="Your workspace">
      Welcome, {profile.displayName}. Review your farm access and choose where to work.
    </PageHeading></section>
    <div className="ws-stats">
      <StatCard label="Farm memberships" value={farms?.length ?? '—'} detail="Farms you can access" icon={<LandPlot size={18}/>}/>
      <StatCard label="Saved fields" value={fieldCount ?? '—'} detail="Across your accessible farms" icon={<LandPlot size={18}/>}/>
      <StatCard label="Active crop cycles" value={operations.data?.activeCrops.length ?? '—'} detail={selected?.name ?? 'Select a farm'} icon={<Sprout size={18}/>}/>
      <StatCard label="Selected farm" value={selected?.name ?? '—'} detail={selected ? [selected.district, selected.province].filter(Boolean).join(', ') || 'Current workspace' : 'Choose an available farm'} icon={<Sprout size={18}/>}/>
      <StatCard label="Your farm role" value={selected ? <span className="ws-role">{selected.role}</span> : '—'} detail="On the selected farm" icon={<ShieldCheck size={18}/>}/>
    </div>
    {selected && <section className="ws-card"><div className="ws-card-heading"><h2>Farm resources</h2></div>
      {resources.data ? <dl className="resource-metrics">
        <div><dt>Equipment</dt><dd>{resources.data.equipment}</dd></div>
        <div><dt>Workforce</dt><dd>{resources.data.workforce}</dd></div>
        <div><dt>Inventory items</dt><dd>{resources.data.inventory}</dd></div>
        <div><dt>Low-stock items</dt><dd>{resources.data.lowStock}</dd></div>
      </dl> : <PlanningFeedback label="Loading farm resources" error={resources.error} retry={resources.reload}/>}
    </section>}
    <div className="ws-overview">
      <section className="ws-card"><div className="ws-card-heading"><h2>Your farms</h2><Link to="/dashboard/farms">View farms <ArrowRight size={16}/></Link></div><FarmMemberships/></section>
      <section className="ws-card"><div className="ws-card-heading"><h2>Upcoming activities</h2>{selected && selected.role !== 'viewer' && <ScheduleLink/>}</div>
        {!selected ? <EmptyState title="Select a farm">Upcoming activities are shown for the selected farm.</EmptyState> :
          selected.role === 'viewer' ? <EmptyState title="Schedule access unavailable">Your role can view crop plans.</EmptyState> :
          operations.data ? <ActivityItems activities={operations.data.upcoming.slice(0,4)} empty="No upcoming activities"/> :
            <PlanningFeedback label="Loading farm activities" error={operations.error} retry={operations.reload}/>}
      </section>
    </div>
  </>;
}

export function ModulePage() {
  const { module } = useParams();
  const { selected, farms, farmError } = useOutletContext<Workspace>();
  const item = modules.find(entry => entry.key === module);
  if (!item) return <><PageHeading section="Workspace" title="Page not found"/><Link to="/dashboard">Return to overview</Link></>;
  if (module === 'finances' && !farms && !farmError) return <Skeleton label="Checking farm access"/>;
  const restricted = module === 'finances' && selected && selected.role !== 'owner';
  return <>
    <PageHeading section={selected?.name ?? 'Workspace'} title={item.title}/>
    <section className="ws-card ws-module">
      {restricted ?
        <EmptyState title="Access restricted" icon={<ShieldCheck size={25}/>}>Financial records are reserved for the selected farm’s owner.</EmptyState> :
        <EmptyState title="Coming in a future release" icon={<item.icon size={25}/>}>{item.preview ?
          <><span>{item.description} </span><Link className="ws-inline-link" to={item.preview}>View the platform preview <ArrowRight size={16}/></Link></> : item.description}</EmptyState>}
    </section>
  </>;
}

export function ProfilePage() {
  const { profile, setProfile } = useOutletContext<Workspace>();
  const [message, setMessage] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    setSaved(false);
    const displayName = String(new FormData(event.currentTarget).get('displayName')).trim();
    if (!displayName) { setMessage('Enter your full name.'); return; }
    setBusy(true);
    try {
      const { data } = await accountApi.patch<Profile>('/auth/profile', { displayName });
      setProfile(data);
      setSaved(true);
    } catch (err) { setMessage(messageFor(err)); }
    finally { setBusy(false); }
  }
  return <><PageHeading section="Profile & settings" title="Your profile">Manage your AgriPak account details.</PageHeading>
    <section className="ws-card ws-account"><div className="ws-card-heading"><h2>Account details</h2><UserRound size={21}/></div>
      <p>{profile.email}</p><div><small>Membership ID</small><p className="break-all font-mono text-sm">{profile.id}</p></div>
      <form onSubmit={save}><Field label="Full name" name="displayName" defaultValue={profile.displayName} required maxLength={100} autoComplete="name"/>
        {message && <p role="alert">{message}</p>}<Button type="submit" className="ws-primary" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</Button></form></section>
    {saved && <Toast message="Profile saved." onDismiss={() => setSaved(false)}/>}
  </>;
}
