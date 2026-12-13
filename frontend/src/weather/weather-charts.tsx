
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Point } from './weather-data';

type Series = {key:keyof Point;label:string;unit:string};
const charts:{title:string;series:Series[]}[] = [
  {title:'Air temperature',series:[{key:'temperature_2m',label:'Temperature',unit:' °C'},{key:'apparent_temperature',label:'Feels like',unit:' °C'}]},
  {title:'Rainfall and probability',series:[{key:'precipitation_probability',label:'Probability',unit:'%'},{key:'rain',label:'Rain',unit:' mm'}]},
  {title:'Wind speed and direction',series:[{key:'wind_speed_10m',label:'Wind',unit:' km/h'},{key:'wind_gusts_10m',label:'Gusts',unit:' km/h'},{key:'wind_direction_10m',label:'Direction from north',unit:'°'}]},
  {title:'Estimated soil conditions',series:[{key:'soil_temperature_0cm',label:'Surface soil',unit:' °C'},{key:'soil_moisture_3_to_9cm',label:'Soil moisture at 3–9 cm',unit:' m³/m³'}]},
  {title:'Solar radiation and reference ET₀',series:[{key:'shortwave_radiation',label:'Solar radiation',unit:' W/m²'},{key:'et0_fao_evapotranspiration',label:'Reference ET₀',unit:' mm'}]},
];
const colors=['#477A46','#527fa1','#a97438'];
export default function WeatherCharts({points}:{points:Point[]}) {
  return <div className="weather-charts">{charts.map(chart=>{
    const series=chart.series.filter(item=>points.some(point=>point[item.key]!=null));
    const axes=[...new Set(series.map(item=>item.unit))];
    return <section className="ws-card weather-chart" key={chart.title}><h3>{chart.title}</h3>
      {series.length?<div className="weather-plot"><ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <LineChart data={points} margin={{top:8,right:4,bottom:2,left:4}}>
          <CartesianGrid vertical={false} stroke="#dae4d6"/><XAxis dataKey="time" tickFormatter={value=>String(value).slice(11,16)} minTickGap={20} tick={{fontSize:11}}/>
          {axes.map((unit,index)=><YAxis key={unit} yAxisId={unit} orientation={index?'right':'left'} width={39} tick={{fontSize:10}}
            domain={unit==='%'?[0,100]:unit==='°'?[0,360]:['auto','auto']}/>)}
          <Legend/><Tooltip labelFormatter={value=>String(value).replace('T',' ')}
            formatter={(value,name)=>value==null?'Unavailable':value+(series.find(item=>item.label===name)?.unit ?? '')}/>
          {series.map((item,index)=><Line key={item.key} dataKey={item.key} name={item.label} yAxisId={item.unit} dot={false}
            stroke={colors[index]} strokeWidth={2} type={item.unit==='°'?'linear':'monotone'} isAnimationActive={false}/>)}
        </LineChart>
      </ResponsiveContainer></div>:<p className="planner-note">No model values available for this day.</p>}
    </section>;
  })}</div>;
}
