
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { pkr } from '../resources/resource-data';
import { Chart as ResourceChart } from '../resources/resource-analytics';
import { operating, sum } from './finance-data';
import type { Snapshot } from './finance-data';

const compact = new Intl.NumberFormat('en-PK',{notation:'compact',maximumFractionDigits:1});
const colors = ['#477A46','#af8548','#34675d'];
type ChartProps = {title:string;data:Record<string,string|number>[];labels:string[];money?:boolean};
function Chart({title,data,labels,money=true}:ChartProps) {
  return <section className="ws-card finance-chart"><h3>{title}</h3>
    {data.length?<div className="finance-plot" role="img" aria-label={title}><ResponsiveContainer width="100%" height="100%" minWidth={0}>
      <BarChart data={data} margin={{top:8,right:8,bottom:10,left:2}}>
        <CartesianGrid stroke="#dce4d6" vertical={false}/><XAxis dataKey="name" tick={{fontSize:11}} minTickGap={10}/>
        <YAxis width={53} tick={{fontSize:11}} tickFormatter={value=>compact.format(Number(value))}/>
        <Tooltip formatter={value=>money?pkr(Number(value)):Number(value).toLocaleString()}/><Legend/>
        {labels.map((name,index)=><Bar key={name} name={name} dataKey={name} fill={colors[index%colors.length]} isAnimationActive={false}/>)}
      </BarChart>
    </ResponsiveContainer></div>:<p className="planner-note">No records for this view.</p>}
  </section>;
}
const unique = (values:string[])=>[...new Set(values)].sort();
export function FinanceCharts({data}:{data:Snapshot}) {
  const monthly = unique(data.rows.filter(row=>row.bucket==='operating').map(row=>row.date.slice(0,7))).map(name=>{
    const totals=operating(data.rows.filter(row=>row.date.startsWith(name)));
    return {name,Revenue:totals.revenue,Expenditure:totals.expenses,Profit:totals.profit};
  });
  const expenses = data.rows.filter(row=>row.bucket==='operating'&&row.direction==='expense');
  const payments = data.loans.flatMap(loan=>loan.installments.flatMap(installment=>installment.payments));
  return <div className="finance-charts">
    <Chart title="Revenue and expenditure over time (PKR)" data={monthly} labels={['Revenue','Expenditure']}/>
    <Chart title="Operating profitability (PKR)" data={monthly} labels={['Profit']}/>
    <Chart title="Operating expenses by category (PKR)" data={unique(expenses.map(row=>row.category)).map(name=>({
      name,Expense:sum(expenses.filter(row=>row.category===name),row=>row.amount),
    }))} labels={['Expense']}/>
    <Chart title="Approved and utilized budgets (PKR)" data={unique(data.budgets.map(item=>item.farm)).map(name=>({
      name,Approved:sum(data.budgets.filter(item=>item.farm===name),item=>item.approved),
      Utilized:sum(data.budgets.filter(item=>item.farm===name),item=>item.utilized),
    }))} labels={['Approved','Utilized']}/>
    <Chart title="Equipment acquisition, recorded rental and maintenance (PKR)" data={data.equipment.map(item=>({
      name:item.name,Acquisition:item.owned??0,Rental:item.rental,Maintenance:item.maintenance,
    }))} labels={['Acquisition','Rental','Maintenance']}/>
    <Chart title="Current inventory valuation (PKR)" data={data.inventory.map(item=>({name:item.name,Valuation:item.value}))} labels={['Valuation']}/>
    <Chart title="Inventory consumption over time (PKR)" data={unique(expenses.filter(row=>row.category==='Inventory consumption').map(row=>row.date.slice(0,7))).map(name=>({
      name,Consumption:sum(expenses.filter(row=>row.category==='Inventory consumption'&&row.date.startsWith(name)),row=>row.amount),
    }))} labels={['Consumption']}/>
    <ResourceChart title="Workforce by specialization" data={data.workforce.map(item=>({name:item.name,value:item.count}))} shape="donut"/>
    <Chart title="Estimated monthly payroll (PKR)" data={data.workforce.map(item=>({name:item.name,Payroll:item.payroll}))} labels={['Payroll']}/>
    <Chart title="Outstanding principal (PKR)" data={data.loans.map(item=>({name:item.code,Outstanding:item.outstanding,Overdue:item.overdue}))} labels={['Outstanding','Overdue']}/>
    <Chart title="Loan repayments by month (PKR)" data={unique(payments.map(item=>item.date.slice(0,7))).map(name=>({
      name,Principal:sum(payments.filter(item=>item.date.startsWith(name)),item=>item.principal),
      Interest:sum(payments.filter(item=>item.date.startsWith(name)),item=>item.interest),
    }))} labels={['Principal','Interest']}/>
    <Chart title="Production by crop (kg)" money={false} data={unique(data.production.map(item=>item.crop)).map(name=>({
      name,Production:sum(data.production.filter(item=>item.crop===name),item=>item.kg),
    }))} labels={['Production']}/>
    <Chart title="Combined harvest yield by crop (kg per recorded acre)" money={false}
      data={unique(data.production.map(item=>item.crop)).map(name=>{
        const records=data.production.filter(item=>item.crop===name&&item.yield>0);
        const acres=sum(records,item=>item.kg/item.yield);
        return {name,Yield:acres?sum(records,item=>item.kg)/acres:0};
      })} labels={['Yield']}/>
    <Chart title="Operating comparison by farm (PKR)" data={unique(data.rows.map(row=>row.farm)).map(name=>{
      const totals=operating(data.rows.filter(row=>row.farm===name));
      return {name,Revenue:totals.revenue,Expenditure:totals.expenses,Profit:totals.profit};
    })} labels={['Revenue','Expenditure','Profit']}/>
  </div>;
}
