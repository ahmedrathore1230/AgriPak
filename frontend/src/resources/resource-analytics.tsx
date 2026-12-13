
import { Area, AreaChart, Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { categories, canAllocate, lowStock, pkr } from './resource-data';
import type { ResourceData, ResourceRecord } from './resource-data';

type Point = {name:string;value:number};
const colors = ['#477A46','#97b362','#336258','#bd893c','#886989','#62859a','#698940'];
const total = (points:Point[]) => points.reduce((sum,p)=>sum+p.value,0);
function group<T>(list:T[], name:(item:T)=>string, value:(item:T)=>number):Point[] {
  const groups = new Map<string,number>();
  for (const item of list) {
    const key = name(item);
    groups.set(key,(groups.get(key) ?? 0)+value(item));
  }
  return Array.from(groups,([name,value])=>({name,value})).filter(item=>item.value !== 0);
}

export function Chart({title,data,shape,money=false}: {title:string;data:Point[];shape:'donut'|'bar'|'area';money?:boolean}) {
  const tip = (value:unknown) => money ? pkr(Number(value)) : String(value);
  return <section className="ws-card resource-chart"><h3>{title}</h3>
    {data.length > 0 ? <>
      <p>{money ? pkr(total(data)) : total(data)}</p>
      <div className="resource-plot" role="img" aria-label={title}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          {shape==='donut' ? <PieChart><Pie data={data} dataKey="value" nameKey="name" innerRadius="54%" outerRadius="82%" isAnimationActive={false}>
            {data.map((item,index)=><Cell key={item.name} fill={colors[index%colors.length]}/>)}
          </Pie><Tooltip formatter={tip}/></PieChart> : shape==='area' ? <AreaChart data={data}>
            <XAxis dataKey="name"/><YAxis width={52}/><Tooltip formatter={tip}/>
            <Area dataKey="value" name="Expenditure" stroke="#477A46" fill="#B8D978" isAnimationActive={false}/>
          </AreaChart> : <BarChart data={data} layout="vertical">
            <XAxis type="number"/><YAxis type="category" dataKey="name" width={92}/><Tooltip formatter={tip}/>
            <Bar dataKey="value" name={title} fill="#477A46" isAnimationActive={false}/>
          </BarChart>}
        </ResponsiveContainer>
      </div>
      {shape==='donut' && <ul className="resource-chart-key">{data.map((item,index)=><li key={item.name}>
        <span style={{background:colors[index%colors.length]}}/>{item.name} · {tip(item.value)}</li>)}</ul>}
    </> : <p className="planner-note">No records available for this chart.</p>}
  </section>;
}

export function WorkforceAnalytics({data}: {data:ResourceData}) {
  return <div className="resource-analytics">
    <section className="ws-card resource-chart"><h3>Availability</h3>
      <p>{data.records.filter(canAllocate).length} available · {data.records.filter(item=>!canAllocate(item)).length} unavailable</p>
    </section>
    <Chart title="Workforce by specialization" data={group(data.records,item=>item.specialization || 'Unspecified',()=>1)} shape="donut"/>
    {data.payroll && <Chart title="Estimated monthly payroll by employment type" data={data.payroll} shape="bar" money/>}
    {Boolean(data.payroll?.length) && <p className="planner-note">Estimates use 26 workdays or 52 weeks divided by 12 per month and include available workers.</p>}
  </div>;
}

export function InventoryAnalytics({data,equipment}: {data:ResourceData;equipment:ResourceRecord[]}) {
  const assets = equipment.map(item=>item.details ?? {});
  const acquisition = assets.reduce((sum,item)=>sum+(item.ownership==='Owned'?Number(item.purchasePrice ?? 0):0),0);
  const rental = assets.reduce((sum,item)=>sum+(item.ownership==='Owned'?0:Number(item.rentalCost ?? 0)),0);
  const maintenance = assets.reduce((sum,item)=>sum+Number(item.maintenanceCost ?? 0),0);
  const expenditure = (data.movements ?? []).filter(item=>item.direction==='in' && item.unitCost !== null)
    .map(item=>({month:(item.purchaseDate || item.occurredAt).slice(0,7),value:item.quantity * Number(item.unitCost)}));
  for (const item of assets) {
    if (item.maintenanceDate && item.maintenanceCost) expenditure.push({month:String(item.maintenanceDate).slice(0,7),value:Number(item.maintenanceCost)});
    if (item.ownership==='Owned' && item.purchaseDate && item.purchasePrice) expenditure.push({month:String(item.purchaseDate).slice(0,7),value:Number(item.purchasePrice)});
    if (item.ownership!=='Owned' && item.rentalDate && item.rentalCost) expenditure.push({month:String(item.rentalDate).slice(0,7),value:Number(item.rentalCost)});
  }
  const thresholds = [...data.records].sort((a,b)=>Number(lowStock(b))-Number(lowStock(a))).slice(0,10);
  return <>
    <section className="ws-card"><h3>Resource totals</h3><dl className="resource-metrics">
      <div><dt>Stock valuation</dt><dd>{pkr(data.records.reduce((sum,item)=>sum+(item.valuation ?? 0),0))}</dd></div>
      <div><dt>Owned acquisitions</dt><dd>{pkr(acquisition)}</dd></div>
      <div><dt>Recorded rental expenses</dt><dd>{pkr(rental)}</dd></div>
      <div><dt>Recorded maintenance</dt><dd>{pkr(maintenance)}</dd></div>
      <div><dt>Low stock</dt><dd>{data.records.filter(lowStock).length}</dd></div>
    </dl></section>
    <div className="resource-analytics">
      <Chart title="Stock valuation by category" data={group(data.records,item=>item.category ? categories[item.category] : 'Other',item=>item.valuation ?? 0)} shape="donut" money/>
      <Chart title="Owned equipment costs by category" data={group(assets.filter(item=>item.ownership==='Owned'),item=>String(item.category ?? 'Other'),item=>Number(item.purchasePrice ?? 0))} shape="bar" money/>
      <Chart title="Dated resource expenditure" data={group(expenditure,item=>item.month,item=>item.value).sort((a,b)=>a.name.localeCompare(b.name))} shape="area" money/>
      <section className="ws-card resource-chart"><h3>Stock vs. minimum thresholds</h3>
        {thresholds.length ? <><p>Up to 10 items, lowest stock prioritized. Each label shows its unit.</p><div className="resource-plot">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <BarChart data={thresholds.map(item=>({...item,label:item.name + ' (' + item.unit + ')'}))} layout="vertical">
              <XAxis type="number"/><YAxis type="category" dataKey="label" width={125} tick={{fontSize:10}}/><Tooltip/>
              <Bar dataKey="stock" name="On hand" fill="#477A46" isAnimationActive={false}/>
              <Bar dataKey="minimumStock" name="Minimum" fill="#b18c46" isAnimationActive={false}/>
            </BarChart>
          </ResponsiveContainer>
        </div></> : <p className="planner-note">Add stock items to compare thresholds.</p>}
      </section>
    </div>
  </>;
}
