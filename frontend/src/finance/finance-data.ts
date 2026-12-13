
export type Ledger = {id:string;code:string;date:string;direction:'income'|'expense';category:string;amount:number|null;payment:string;
  notes:string|null;bucket:string;posted:boolean;farmId:string;farm:string;fieldId?:string;field?:string};
export type Budget = {id:string;purpose:string;farm:string;request?:string;amount:number;approved:number;disbursed:number;
  utilized:number;remaining:number;status:string;fieldId?:string;history:{action:string;at:string;amount:number}[]};
export type ResourceRequest = {id:string;code:string;title:string;status:string;farm:string;fieldId?:string;estimate:number|null;actual:number;funded:boolean};
export type Installment = {id:string;date:string;principal:number;interest:number;payments:{date:string;principal:number;interest:number}[]};
export type Loan = {id:string;code:string;lender:string;purpose:string;farm:string;date:string;principal:number;rate:number;terms:number;
  outstanding:number;overdue:number;installments:Installment[]};
export interface Snapshot {
  rows:Ledger[];budgets:Budget[];requests:ResourceRequest[];loans:Loan[];
  equipment:{name:string;owned:number;rental:number;maintenance:number}[];
  inventory:{name:string;value:number}[];workforce:{name:string;count:number;payroll:number}[];
  production:{crop:string;field:string;farm:string;date:string;kg:number;yield:number}[];
}
export const sum = <T,>(records:T[], amount:(item:T)=>number|null|undefined) => records.reduce((accrued,item)=>accrued+(amount(item) ?? 0),0);
export function operating(rows:Ledger[]) {
  const entries = rows.filter(row=>row.bucket==='operating');
  const revenue = sum(entries.filter(row=>row.direction==='income'),row=>row.amount);
  const expenses = sum(entries.filter(row=>row.direction==='expense'),row=>row.amount);
  return {revenue,expenses,profit:revenue-expenses};
}
export function exportCsv(rows:Ledger[]) {
  const stringify = (cell:unknown) => {
    const value = String(cell ?? '');
    return '"' + (/^\s*[=+\-@\t\r]/.test(value)?"'":"") + value.replaceAll('"','""') + '"';
  };
  const csv = [['ID','Date','Farm','Field','Direction','Category','Accounting treatment','Payment','PKR','Description'],
    ...rows.map(row=>[row.code,row.date,row.farm,row.field,row.direction,row.category,row.bucket,row.payment,row.amount,row.notes])]
    .map(row=>row.map(stringify).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}));
  const anchor = document.createElement('a');
  anchor.href=url;anchor.download='agripak-financial-transactions.csv';anchor.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
