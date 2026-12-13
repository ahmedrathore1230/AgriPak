
import { useState } from 'react';
import { Field } from '../ui/workspace-ui';
import { optionList, Options, RecordEditor } from '../planning/planning-ui';
import type { CropPlan } from '../planning/planning-data';
import { optional, paid, today, value } from './harvest-page';
import type { Budget, Installment, Ledger, ResourceRequest } from './finance-data';

export type Edit = {kind:'budget';request?:ResourceRequest} | {kind:'decision';budget:Budget;action:'approve'|'reject'|'disburse'}
  | {kind:'loan'} | {kind:'transaction'} | {kind:'payment';installment:Installment} | {kind:'settle';row:Ledger};
type Props = {edit:Edit;path:string;fields:{id:string;name:string}[];cycles:CropPlan['cycles'];budgets:Budget[];close:()=>void;saved:()=>void};
const cash = {type:'number',step:'.01',min:'.01',required:true} as const;

export function FinanceEditor({edit,path,fields,cycles,budgets,close,saved}:Props) {
  const [operationId] = useState(()=>crypto.randomUUID());
  const [field,setField] = useState('');
  const common = {onClose:close,onSaved:saved};
  const fieldOptions = fields.map(({id,name})=>({id,label:name}));
  if (edit.kind==='settle') return <RecordEditor {...common} title="Mark transaction paid" path={path+'/transactions/'+edit.row.id+'/settle'} payload={()=>({})}>
    <p>{edit.row.code} · {edit.row.category}</p>
  </RecordEditor>;
  if (edit.kind==='budget') return <RecordEditor {...common} title="Request budget" path={path+'/budgets'} payload={data=>({
    purpose:value(data,'purpose'),amount:Number(value(data,'amount')),fieldId:edit.request?.fieldId ?? optional(data,'fieldId'),requestId:edit.request?.id,
  })}>
    <Field label="Purpose" name="purpose" defaultValue={edit.request?.title} required maxLength={300}/>
    <Field label="Requested amount (PKR)" name="amount" {...cash} defaultValue={edit.request?.estimate ?? undefined}/>
    {!edit.request && <Options label="Field" name="fieldId" optional options={fieldOptions}/>}
  </RecordEditor>;
  if (edit.kind==='decision') return <RecordEditor {...common} title={edit.action==='approve'?'Approve budget':edit.action==='reject'?'Reject budget':'Disburse funds'}
    path={path+'/budgets/'+edit.budget.id+'/actions'} payload={data=>({operationId,action:edit.action,amount:edit.action==='reject'?undefined:Number(value(data,'amount'))})}>
    <p>{edit.budget.purpose}</p>{edit.action!=='reject' && <Field label="Amount (PKR)" name="amount" {...cash}
      max={edit.action==='approve'?edit.budget.amount:edit.budget.approved-edit.budget.disbursed}
      defaultValue={edit.action==='approve'?edit.budget.amount:undefined}/>}
  </RecordEditor>;
  if (edit.kind==='loan') return <RecordEditor {...common} title="Record loan" path={path+'/loans'} payload={data=>({
    lender:value(data,'lender'),purpose:value(data,'purpose'),date:value(data,'date'),principal:Number(value(data,'principal')),
    rate:Number(value(data,'rate')),months:Number(value(data,'months')),
  })}>
    <Field label="Lender" name="lender" required maxLength={160}/><Field label="Purpose" name="purpose" required maxLength={300}/>
    <div className="resource-form-grid"><Field label="Principal (PKR)" name="principal" {...cash}/>
      <Field label="Annual interest rate (%)" name="rate" type="number" min="0" max="100" step=".0001" defaultValue="0" required/>
      <Field label="Borrowing date" name="date" type="date" max={today()} defaultValue={today()} required/>
      <Field label="Monthly installments" name="months" type="number" min="1" max="120" step="1" required/></div>
    <p className="planner-note">The schedule uses equal principal installments with interest on scheduled outstanding principal.</p>
  </RecordEditor>;
  if (edit.kind==='payment') return <RecordEditor {...common} title="Record installment payment" path={path+'/installments/'+edit.installment.id+'/payments'}
    payload={data=>({operationId,date:value(data,'date'),principal:Number(value(data,'principal')),interest:Number(value(data,'interest'))})}>
    <Field label="Payment date" name="date" type="date" max={today()} defaultValue={today()} required/>
    <div className="resource-form-grid"><Field label="Principal payment (PKR)" name="principal" {...cash} min="0"
      max={edit.installment.principal} defaultValue={edit.installment.principal}/>
      <Field label="Interest payment (PKR)" name="interest" {...cash} min="0" max={edit.installment.interest} defaultValue={edit.installment.interest}/></div>
  </RecordEditor>;
  return <RecordEditor {...common} title="Record transaction" path={path+'/transactions'} payload={data=>({
    date:value(data,'date'),amount:Number(value(data,'amount')),category:value(data,'category'),direction:value(data,'direction'),
    payment:value(data,'payment'),description:value(data,'description'),fieldId:field || undefined,cycleId:optional(data,'cycleId'),budgetId:optional(data,'budgetId'),
  })}>
    <div className="resource-form-grid">
      <Options label="Direction" name="direction" value="expense" options={optionList({income:'Income',expense:'Expense'})}/>
      <Field label="Category" name="category" required maxLength={100}/>
      <Field label="Amount (PKR)" name="amount" {...cash}/><Field label="Date" name="date" type="date" defaultValue={today()} required/>
      <Options label="Payment status" name="payment" value="paid" options={optionList(paid)}/>
      <Options label="Field" name="fieldId" optional value={field} onChange={setField} options={fieldOptions}/>
      <Options key={field} label="Crop cycle" name="cycleId" optional options={cycles.filter(cycle=>!field || cycle.fieldId===field)
        .map(cycle=>({id:cycle.id,label:cycle.cropName+' · '+cycle.fieldName+' · '+cycle.seasonName}))}/>
      <Options label="Approved standalone budget" name="budgetId" optional
        options={budgets.filter(item=>item.status==='approved'&&!item.request).map(item=>({id:item.id,label:item.purpose}))}/>
    </div><Field label="Description" name="description" required maxLength={1000}/>
  </RecordEditor>;
}
