
import {Bar,BarChart,Line,LineChart,Pie,PieChart,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts';
import type {GroundedChart} from './chat-state';
export default function Chart({chart}:{chart:GroundedChart}) {
  if(!['bar','line','pie'].includes(chart.type)||!chart.points.length||
    chart.points.some(point=>!Number.isFinite(point.value)))return null;
  const tip=(value:unknown)=>Number(value).toLocaleString()+' '+chart.unit;
  const axes=<><XAxis dataKey="name" tick={{fontSize:10}}/><YAxis width={55} tickFormatter={value=>new Intl.NumberFormat('en',{notation:'compact'}).format(Number(value))}/><Tooltip formatter={tip}/></>;
  return <figure><figcaption>{chart.title}</figcaption><div className="copilot-grounded-plot"><ResponsiveContainer width="100%" height="100%" minWidth={0}>
    {chart.type==='pie'?<PieChart><Pie data={chart.points} dataKey="value" nameKey="name" fill="#477a46" isAnimationActive={false}/><Tooltip formatter={tip}/></PieChart>:
      chart.type==='line'?<LineChart data={chart.points}>{axes}<Line dataKey="value" stroke="#477a46" isAnimationActive={false}/></LineChart>:
      <BarChart data={chart.points}>{axes}<Bar dataKey="value" fill="#477a46" isAnimationActive={false}/></BarChart>}
  </ResponsiveContainer></div></figure>;
}
