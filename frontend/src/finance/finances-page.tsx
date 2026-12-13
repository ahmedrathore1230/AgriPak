
import { lazy, Suspense, useState } from 'react';
import { Link, useOutletContext } from 'react-router';
import type { Workspace } from '../pages/workspace';
import { useFarmFields } from '../farms/records';
import { farmUrl, usePlanning } from '../planning/planning-data';
import type { CropPlan } from '../planning/planning-data';
import { Options, PlanningFeedback } from '../planning/planning-ui';
import { Badge, Button, EmptyState, Field, Modal, PageHeading } from '../ui/workspace-ui';
import { pkr } from '../resources/resource-data';
import { exportCsv, operating, sum } from './finance-data';
import type { Loan, Snapshot } from './finance-data';
import { FinanceEditor } from './finance-editors';
import type { Edit } from './finance-editors';
import './finance.css';

const Map = lazy(()=>import('./field-finance-map'));
const Charts = lazy(()=>import('./finance-charts').then(module=>({default:module.FinanceCharts})));
const tabs = ['Financial Overview','Field Analysis','Budgets & Requests','Loans & Liabilities','Resource Analytics','Transactions & Reports'] as const;
type Tab = typeof tabs[number];
type FieldDetails = {name:string;acres:number;crops:string[];workers:string[];equipment:string[];activities:string[];requests:string[]};
const money = (value:number|null) => value===null?'Unpriced':pkr(value);
const requestStatus:Record<string,string> = {draft:'Draft',pending:'Pending approval',approved:'Approved',rejected:'Rejected',partial:'Partially fulfilled',fulfilled:'Fulfilled',cancelled:'Cancelled'};

export default function FinancesPage() {
  const {selected,farms} = useOutletContext<Workspace>();
  return <Finances key={selected?.id ?? ''} farmId={selected?.id} farmName={selected?.name} owner={selected?.role==='owner'}
    financialAccess={selected?.role==='owner'||selected?.role==='accountant'} hasOwnership={Boolean(farms?.some(farm=>farm.role==='owner'))} loading={!farms}/>;
}

function Finances({farmId,farmName,owner,financialAccess,hasOwnership,loading}:{farmId?:string;farmName?:string;owner:boolean;financialAccess:boolean;hasOwnership:boolean;loading:boolean}) {
  const [all,setAll] = useState(false);
  const [tab,setTab] = useState<Tab>(tabs[0]);
  const [from,setFrom] = useState('');
  const [to,setTo] = useState('');
  const [fieldId,setFieldId] = useState('');
  const [seasonId,setSeasonId] = useState('');
  const [edit,setEdit] = useState<Edit>();
  const [openLoan,setOpenLoan] = useState<string>();
  const [search,setSearch] = useState('');
  const farmPath = farmId && financialAccess && !all ? farmUrl(farmId,'finances'):undefined;
  const query = new URLSearchParams();
  if (from) query.set('from',from);
  if (to) query.set('to',to);
  if (farmPath && fieldId) query.set('fieldId',fieldId);
  if (farmPath && seasonId) query.set('seasonId',seasonId);
  const path = all && hasOwnership?'/finances':farmPath;
  const report = usePlanning<Snapshot>(path && (!from || !to || from<=to) ? path+'?'+query : undefined);
  const fields = useFarmFields(farmPath?farmId:undefined);
  const crops = usePlanning<CropPlan>(farmPath?farmUrl(farmId!,'crops'):undefined);
  const field = fields.fields?.find(item=>item.id===fieldId);
  const context = usePlanning<FieldDetails>(farmPath&&fieldId&&tab==='Field Analysis'?farmPath+'/fields/'+fieldId:undefined);
  const data = report.data;
  const loan = data?.loans.find(item=>item.id===openLoan);
  const filtered = (data?.rows ?? []).filter(row=>[row.code,row.category,row.field,row.farm,row.payment,row.notes]
    .some(text=>text?.toLowerCase().includes(search.trim().toLowerCase())));
  function saved() { setEdit(undefined);report.reload(); }
  return <div className="finance-stack">
    <PageHeading section={all?'Authorized farms':farmName ?? 'Workspace'} title="Finances">Review operating results, budgets, assets and financing.</PageHeading>
    {loading ? <PlanningFeedback label="Checking farm access" retry={report.reload}/> : <>
      {hasOwnership&&<div className="planner-switch" aria-label="Report scope">
        <Button aria-pressed={!all} onClick={()=>setAll(false)}>Selected farm</Button>
        <Button aria-pressed={all} onClick={()=>{setAll(true);if(tab==='Field Analysis')setTab('Financial Overview');}}>All owned farms</Button>
      </div>}
      {!path ? <EmptyState title="Financial access restricted">Select a farm you own to review financial records.</EmptyState> : <>
        <div className="planner-switch" aria-label="Financial views">{tabs.filter(item=>!all || item!=='Field Analysis').map(item=>
          <Button key={item} aria-pressed={tab===item} onClick={()=>setTab(item)}>{item}</Button>)}</div>
        <div className="finance-filters">
          <Field label="From date" type="date" value={from} onChange={event=>setFrom(event.target.value)}/>
          <Field label="Through date" type="date" value={to} onChange={event=>setTo(event.target.value)}/>
          {farmPath&&<><Options label="Field" name="field" optional value={fieldId} onChange={setFieldId}
            options={(fields.fields ?? []).map(item=>({id:item.id,label:item.name}))}/>
            <Options label="Season" name="season" optional value={seasonId} onChange={setSeasonId}
              options={(crops.data?.seasons ?? []).map(item=>({id:item.id,label:item.name}))}/></>}
        </div>
        <p className="planner-note">Date filters cover transactions and production. Assets, workforce, budgets and loan balances show current records.</p>
        {from&&to&&from>to ? <p role="alert">Choose an end date on or after the start date.</p> :
          !data ? <PlanningFeedback label="Loading financial records" error={report.error} retry={report.reload}/> : <>
            {tab==='Financial Overview'&&<Overview data={data}/>}
            {tab==='Field Analysis'&&<div className="finance-stack">
              <Suspense fallback={<p>Loading map</p>}>
                {fields.fields?.some(item=>item.boundary) && <Map fields={fields.fields} selected={field} onPick={setFieldId}/>}
              </Suspense>
              {!fieldId?<EmptyState title="Select a field">Use the field selector or select a boundary on the map.</EmptyState> :
                !context.data?<PlanningFeedback label="Loading field resources" error={context.error} retry={context.reload}/>:
                <FieldSummary details={context.data} data={data}/>}
              {!!fieldId&&<p className="planner-note">Clear the field filter for farm-wide totals. The overview lists operating expenses recorded without field attribution.</p>}
            </div>}
            {tab==='Budgets & Requests'&&<div className="finance-stack">
              <div className="record-actions">{farmPath&&owner&&<Button className="ws-primary" onClick={()=>setEdit({kind:'budget'})}>Request budget</Button>}
                <Link className="ws-inline-link" to="/dashboard/requests">Open Request Form</Link></div>
              <div className="finance-grid">{data.budgets.map(item=><article className="ws-card finance-card" key={item.id}>
                <div className="ws-card-heading"><h3>{item.purpose}</h3><Badge>{item.status}</Badge></div><p>{item.farm} {item.request&&'· '+item.request}</p>
                <p>Requested {pkr(item.amount)} · Approved {pkr(item.approved)}</p><p>Disbursed {pkr(item.disbursed)} · Utilized {pkr(item.utilized)}</p>
                <p>Remaining {pkr(item.remaining)}</p>
                {item.history.length>0&&<details><summary>Budget history</summary><ul>{item.history.map((event,index)=>
                  <li key={index}>{event.action} · {event.at.slice(0,10)} · {pkr(event.amount)}</li>)}</ul></details>}
                {farmPath&&<div className="record-actions">
                  {owner&&item.status==='pending'&&<><Button onClick={()=>setEdit({kind:'decision',budget:item,action:'approve'})}>Approve</Button>
                    <Button onClick={()=>setEdit({kind:'decision',budget:item,action:'reject'})}>Reject</Button></>}
                  {item.status==='approved'&&item.disbursed<item.approved&&<Button onClick={()=>setEdit({kind:'decision',budget:item,action:'disburse'})}>Disburse</Button>}
                </div>}
              </article>)}</div>
              {!data.budgets.length&&<EmptyState title="No budget records">Create a standalone budget or fund an approved resource request.</EmptyState>}
              <section className="ws-card"><h2>Resource requests</h2><ul className="request-lines">{data.requests.map(item=><li key={item.id}>
                <strong>{item.code} · {item.title}</strong><span>{item.farm} · {requestStatus[item.status] ?? item.status}</span>
                <span>Estimated {money(item.estimate)} · Fulfillment cost {pkr(item.actual)}</span>
                {farmPath&&owner&&!item.funded&&['approved','partial','fulfilled'].includes(item.status)&&<Button onClick={()=>setEdit({kind:'budget',request:item})}>Create linked budget</Button>}
              </li>)}</ul>{!data.requests.length&&<p>No matching resource requests.</p>}</section>
            </div>}
            {tab==='Loans & Liabilities'&&<div className="finance-stack">
              {farmPath&&owner&&<div><Button className="ws-primary" onClick={()=>setEdit({kind:'loan'})}>Record loan</Button></div>}
              <div className="finance-grid">{data.loans.map(item=><article className="ws-card finance-card" key={item.id}>
                <div className="ws-card-heading"><h3>{item.code} · {item.lender}</h3><Badge>{loanStatus(item)}</Badge></div>
                <p>{item.farm} · {item.purpose}</p><p>Outstanding principal {pkr(item.outstanding)} · Overdue {pkr(item.overdue)}</p>
                <div><Button onClick={()=>setOpenLoan(item.id)}>Repayment schedule</Button></div>
              </article>)}</div>{!data.loans.length&&<EmptyState title="No loan records">Saved loans and repayment schedules appear here.</EmptyState>}
            </div>}
            {tab==='Resource Analytics'&&<Suspense fallback={<p>Loading financial charts</p>}><Charts data={data}/></Suspense>}
            {tab==='Transactions & Reports'&&<section className="ws-card finance-stack">
              <div className="record-actions">
                {farmPath&&<Button className="ws-primary" onClick={()=>setEdit({kind:'transaction'})}>Record transaction</Button>}
                <Button disabled={!filtered.length} onClick={()=>exportCsv(filtered)}>Export CSV</Button>
              </div>
              <Field label="Search transactions" type="search" value={search} onChange={event=>setSearch(event.target.value)}/>
              <p>{filtered.length} entries · Operating revenue {pkr(operating(filtered).revenue)} · Operating expenditure {pkr(operating(filtered).expenses)}</p>
              {filtered.length ? <div className="ws-table-wrap"><table className="finance-table"><thead><tr>
                <th>Date / reference</th><th>Category / scope</th><th>Amount</th><th>Payment</th>
              </tr></thead><tbody>{filtered.map(row=><tr key={row.id}>
                <td>{row.date}<br/>{row.code}</td><td>{row.category}<br/>{row.farm} · {row.field ?? 'Unallocated'}<br/>{row.bucket}</td>
                <td>{row.direction==='income'?'+':'−'} {money(row.amount)}</td><td>{row.payment}
                  {farmPath&&row.posted&&row.payment==='unpaid'&&<Button onClick={()=>setEdit({kind:'settle',row})}>Mark paid</Button>}</td>
              </tr>)}</tbody></table></div>:<EmptyState title="No matching transactions">Adjust filters or add a record.</EmptyState>}
            </section>}
          </>}
      </>}
    </>}
    {loan&&<Modal title={loan.code+' · Repayment schedule'} open onClose={()=>setOpenLoan(undefined)}><div className="record-dialog">
      <p>{loan.date} · {pkr(loan.principal)} at {loan.rate}% annually</p>
      <ul className="request-lines">{loan.installments.map(item=><li key={item.id}><strong>Due {item.date}</strong>
        <span>Principal remaining {pkr(item.principal)} · Interest {pkr(item.interest)}</span>
        {item.payments.map((payment,index)=><span key={index}>{payment.date} · Paid {pkr(payment.principal)} principal and {pkr(payment.interest)} interest</span>)}
        {farmPath&&item.principal+item.interest>0&&<Button onClick={()=>{setOpenLoan(undefined);setEdit({kind:'payment',installment:item});}}>Record payment</Button>}
      </li>)}</ul>
    </div></Modal>}
    {edit&&farmPath&&<FinanceEditor edit={edit} path={farmPath} fields={fields.fields ?? []} cycles={crops.data?.cycles ?? []}
      budgets={data?.budgets ?? []} close={()=>setEdit(undefined)} saved={saved}/>}
  </div>;
}

function loanStatus(loan:Loan) {
  return loan.overdue>0?'Overdue':loan.installments.some(item=>item.interest+item.principal>0)?'Active':'Repaid';
}
function Metrics({values}:{values:[string,string][]}) {
  return <dl className="finance-kpis">{values.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}
function Overview({data}:{data:Snapshot}) {
  const totals = operating(data.rows);
  return <section className="ws-card"><h2>Operating and balance summary</h2>
    <Metrics values={[
      ['Revenue',pkr(totals.revenue)],['Operating expenditure',pkr(totals.expenses)],['Operating profit',pkr(totals.profit)],
      ['Profit margin',totals.revenue?(totals.profit/totals.revenue*100).toFixed(1)+'%':'—'],
      ['Available disbursed funds',pkr(sum(data.budgets,item=>item.remaining))],
      ['Outstanding loan principal',pkr(sum(data.loans,item=>item.outstanding))],
      ['Equipment acquisition value',pkr(sum(data.equipment,item=>item.owned))],['Current consumable stock',pkr(sum(data.inventory,item=>item.value))],
      ['Inventory purchases · separate from consumption',pkr(sum(data.rows.filter(row=>row.bucket==='inventory purchase'),row=>row.amount))],
      ['Paid operating revenue by transaction date',pkr(sum(data.rows.filter(row=>row.bucket==='operating'&&row.direction==='income'&&row.payment==='paid'),row=>row.amount))],
      ['Unpaid revenue',pkr(sum(data.rows.filter(row=>row.direction==='income'&&row.payment==='unpaid'),row=>row.amount))],
      ['Unpaid expenses',pkr(sum(data.rows.filter(row=>row.direction==='expense'&&row.payment==='unpaid'),row=>row.amount))],
      ['Unallocated operating expenses in this view',pkr(sum(data.rows.filter(row=>row.bucket==='operating'&&row.direction==='expense'&&!row.fieldId),row=>row.amount))],
    ]}/>
    <p className="planner-note">Loan inflows and principal repayments are financing. Inventory purchases and equipment acquisitions are reported separately. Payroll charts show estimates.</p>
    {data.rows.some(row=>row.amount===null)&&<p className="planner-note">Unpriced records are visible in Transactions and excluded from totals.</p>}
  </section>;
}
function FieldSummary({details,data}:{details:FieldDetails;data:Snapshot}) {
  const totals=operating(data.rows);
  const groups:[string,string[]][]=[['Active crops',details.crops],['Assigned workers',details.workers],['Allocated equipment',details.equipment],
    ['Scheduled activities',details.activities],['Requested resources',details.requests]];
  return <section className="ws-card"><h2>{details.name} · {details.acres.toFixed(2)} acres</h2>
    <Metrics values={[
      ['Approved budget',pkr(sum(data.budgets,item=>item.approved))],['Utilized budget',pkr(sum(data.budgets,item=>item.utilized))],
      ['Inventory consumption',pkr(sum(data.rows.filter(row=>row.category==='Inventory consumption'),row=>row.amount))],
      ['Actual operating expenditure',pkr(totals.expenses)],['Harvest revenue',pkr(sum(data.rows.filter(row=>row.category==='Produce sales'),row=>row.amount))],
      ['Operating profitability',pkr(totals.profit)],
    ]}/>
    <div className="finance-grid">{groups.map(([label,list])=><div key={label}><h3>{label}</h3><p>{list.join(', ') || 'None recorded'}</p></div>)}</div>
  </section>;
}
