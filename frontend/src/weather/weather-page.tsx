
import { Component, lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Cloud, CloudFog, CloudLightning, CloudRain, CloudSnow, Droplets, Gauge, MapPin, Moon, RefreshCw, Sprout, Sun, Sunrise, Sunset, Thermometer, Wind } from 'lucide-react';
import { Link } from 'react-router';
import { accountApi } from '../auth/supabase';
import { acres,useFarmFields } from '../farms/records';
import type { Farm } from '../farms/records';
import { weatherTint } from '../farms/weather-pattern';
import { recordError } from '../farms/records';
import { farmUrl,useOperations } from '../planning/planning-data';
import { Options, PlanningFarm, PlanningFeedback } from '../planning/planning-ui';
import { Badge,Button,EmptyState,PageHeading } from '../ui/workspace-ui';
import { agriculturalEffect,clockLabel,condition,dateLabel,effects,measure,selectForecast } from './weather-data';
import type { Point,WeatherResponse } from './weather-data';
import './weather.css';

const FarmWeatherMap=lazy(()=>import('./weather-map'));
const Charts=lazy(()=>import('./weather-charts'));
const icons={sun:Sun,night:Moon,cloud:Cloud,rain:CloudRain,storm:CloudLightning,fog:CloudFog,snow:CloudSnow,heat:Sun,wind:Wind,dry:Sprout,frost:Thermometer};

class WeatherBoundary extends Component<{label:string;children:ReactNode},{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError() {return {failed:true};}
  render() {
    if(!this.state.failed)return this.props.children;
    return <section className="ws-card" role="alert">
      <p>{this.props.label} could not be displayed.</p>
      <Button onClick={()=>this.setState({failed:false})}>Try again</Button>
    </section>;
  }
}

function useWeather(path:string) {
  const [result,setResult]=useState<{path:string;data?:WeatherResponse;error?:string}>();
  const [busy,setBusy]=useState(false);
  const abortRef=useRef<AbortController|null>(null);
  function fetchWeather(target:string,manual=false) {
    if(abortRef.current) return;
    const abort=new AbortController();
    abortRef.current=abort;
    setBusy(true);
    const request=manual?accountApi.post<WeatherResponse>(target.replace(/(\/weather)(\?|$)/,'$1/refresh$2'),undefined,{signal:abort.signal})
      :accountApi.get<WeatherResponse>(target,{signal:abort.signal});
    void request.then(({data})=>{
      if(!abort.signal.aborted) setResult({path:target,data});
    }).catch(error=>{
      if(!abort.signal.aborted) setResult(previous=>({path:target,data:previous?.path===target?previous.data:undefined,error:recordError(error)}));
    }).finally(()=>{
      if(abortRef.current===abort){abortRef.current=null;setBusy(false);}
    });
  }
  useEffect(()=>{
    fetchWeather(path);
    const timer=window.setInterval(()=>fetchWeather(path),30*60000);
    return ()=>{window.clearInterval(timer);abortRef.current?.abort();abortRef.current=null;};
  },[path]);
  return {data:result?.path===path?result?.data:undefined,error:result?.path===path?result?.error:undefined,busy,
    refresh:()=>fetchWeather(path,true),retry:()=>fetchWeather(path)};
}

export default function WeatherPage() {
  return <PlanningFarm title="Weather">{farm=><WeatherBoundary key={farm.id} label="Weather">
    <FarmWeather farm={farm}/>
  </WeatherBoundary>}</PlanningFarm>;
}
function FarmWeather({farm}:{farm:Farm}) {
  const fields=useFarmFields(farm.id);
  const operations=useOperations(farm.id);
  const [fieldId,setFieldId]=useState('');
  const [selection,setSelection]=useState('now');
  const [overlays,setOverlays]=useState(true);
  const path=farmUrl(farm.id,'weather')+(fieldId?'?field='+encodeURIComponent(fieldId):'');
  const request=useWeather(path);
  const forecast=request.data?.weather;
  const selected=forecast?selectForecast(forecast,selection):undefined;
  const currentHour=forecast?.hourly.find(point=>point.time.slice(0,13)===forecast.current.time.slice(0,13));
  const point=selection==='now'&&selected?{...currentHour,...selected}:selected;
  const day=forecast?.daily.find(item=>item.time===point?.time.slice(0,10));
  const chartDay=day?.time ?? forecast?.daily[0]?.time;
  const chartPoints=forecast?.hourly.filter(item=>item.time.startsWith(chartDay ?? '')) ?? [];
  const site=request.data?.site;
  const mapped=fields.fields?.find(item=>item.id===(fieldId||site?.fieldId));
  const conditionInfo=condition(point?.weather_code,point?.is_day);
  const Icon=conditionInfo.effect?icons[conditionInfo.effect]:Cloud;
  const effect=point&&request.data?agriculturalEffect(point,request.data.thresholds):null;
  const direction=point?.wind_direction_10m;
  const layer=useMemo(()=>overlays&&effect&&mapped?.boundary?{fieldId:mapped.id,effect,direction}:undefined,[overlays,effect,mapped,direction]);
  const location=request.data?.location;
  const geographic=[...new Set([location?.locality,location?.district,location?.province,location?.country]
    .filter((part):part is string=>Boolean(part)))].join(', ');
  const savedLabel=[site?.district,site?.province].filter(Boolean).join(', ');
  const crops=operations.data?.activeCrops.filter(crop=>crop.fieldId===mapped?.id).map(crop=>crop.cropName).join(', ');
  const pick=(id:string)=>{setFieldId(id);setSelection('now');};
  return <div className="weather-page">
    <div className="record-header weather-header"><PageHeading section={farm.name} title="Weather">Forecasts for your registered fields.</PageHeading>
      <Options label="Weather location" name="location" value={fieldId||'farm'} options={[{id:'farm',label:'Farm overview'},
        ...(fields.fields ?? []).map(item=>({id:item.id,label:item.name+(item.boundary?'':' · no boundary')}))]}
        onChange={value=>pick(value==='farm'?'':value)}/></div>
    {fields.error&&<PlanningFeedback label="Loading fields" error={fields.error} retry={fields.retry}/>}
    <div className="weather-main">
      <section className="weather-current" aria-label="Weather conditions">
        <div className="weather-current-top"><div>
          <div className="weather-location"><MapPin size={17}/><strong>{geographic || savedLabel || farm.name}</strong></div>
          <p>{farm.name}{site?.fieldName&&' · '+site.fieldName}{!fieldId&&site?.fieldName&&' (representative field)'}</p>
          {!geographic&&savedLabel&&<small>Saved farm locality · reverse geocoding unavailable</small>}
        </div><Button aria-label="Refresh weather" onClick={request.refresh} disabled={request.busy || request.data?.weather===null}><RefreshCw size={17}/> Refresh</Button></div>
        {request.error&&<p role="alert" className="weather-warning">{request.error}{forecast?' · Showing last loaded forecast':''}</p>}
        {!forecast ? request.data?.weather===null?
          <EmptyState title="No saved boundary for this location">Draw a field boundary in Farm Vision to fetch location-based weather.</EmptyState>:
          <p role="status">{request.busy?'Retrieving weather from Open-Meteo…':'Weather is unavailable.'}</p> : <>
            <div className="weather-reading"><div><Badge>{selection==='now'?'Current weather':'Forecast · '+clockLabel(point?.time)}</Badge>
              <div className="weather-temperature">{measure(point?.temperature_2m,'°',1)}{point?.temperature_2m!=null&&<small>C</small>}</div><strong>{conditionInfo.text}</strong></div>
              <Icon size={94} strokeWidth={1.2} aria-hidden="true"/></div>
            <dl className="weather-metrics">
              <div><dt><Thermometer size={15}/> Feels like</dt><dd>{measure(point?.apparent_temperature,' °C',1)}</dd></div>
              <div><dt><Droplets size={15}/> Humidity</dt><dd>{measure(point?.relative_humidity_2m,'%')}</dd></div>
              <div><dt><CloudRain size={15}/> Rain</dt><dd>{measure(point?.rain,' mm',2)}{selection==='now'?' / '+Math.round(forecast.interval/60)+' min':' / hour'}</dd></div>
              <div><dt><Cloud size={15}/> Cloud cover</dt><dd>{measure(point?.cloud_cover,'%')}</dd></div>
              <div><dt><Wind size={15}/> Wind / gusts</dt><dd>{measure(point?.wind_speed_10m)} / {measure(point?.wind_gusts_10m,' km/h')}{direction!=null&&' · from '+measure(direction,'°')}</dd></div>
              <div><dt><Gauge size={15}/> Surface pressure</dt><dd>{measure(point?.surface_pressure,' hPa',1)}</dd></div>
              <div><dt><Sprout size={15}/> Estimated soil moisture</dt><dd>{measure(point?.soil_moisture_3_to_9cm,' m³/m³',3)}</dd></div>
              <div><dt><Thermometer size={15}/> Estimated surface soil</dt><dd>{measure(point?.soil_temperature_0cm,' °C',1)}</dd></div>
              <div><dt><Sunrise size={15}/> Sunrise</dt><dd>{clockLabel(day?.sunrise)}</dd></div>
              <div><dt><Sunset size={15}/> Sunset</dt><dd>{clockLabel(day?.sunset)}</dd></div>
            </dl>
            <p className="weather-updated">{request.data?.stale?'Saved forecast · provider unavailable or delayed · ':''}
              Last successful update {request.data?.updatedAt&&new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short',
                timeZone:forecast.timezone}).format(new Date(request.data.updatedAt))} · {forecast.timezone}</p>
            {request.data?.refreshLimited&&<p role="status" className="weather-updated">Manual refresh is available once every five minutes per location.</p>}
          </>}
      </section>
      <section className="ws-card weather-map-card"><div className="ws-card-heading"><h2>Farm weather map</h2>
        <Button aria-pressed={overlays} onClick={()=>setOverlays(!overlays)}>{overlays?'Overlays on':'Overlays off'}</Button></div>
        <WeatherBoundary label="Farm weather map">
          <Suspense fallback={<p>Loading field map…</p>}><FarmWeatherMap fields={fields.fields} selected={mapped}
            onPick={pick} weather={layer} crops={operations.data?.activeCrops}/></Suspense>
        </WeatherBoundary>
        <div className="weather-map-caption">
          <strong>{mapped?.name ?? 'Select a mapped field'}</strong>
          {mapped&&<span>{acres(mapped.areaHa)} acres · {crops || 'No active crop'}{point&&' · '+measure(point.temperature_2m,' °C',1)}</span>}
          <span>{overlays&&effect&&<i className="weather-swatch" style={{background:weatherTint[effect]}} aria-hidden="true"/>}
            {overlays&&effect?effects[effect]:'Weather overlay inactive'} · Model visualization, not satellite imagery or live radar.</span>
        </div>
      </section>
    </div>
    {forecast&&<>
      <section className="ws-card weather-forecast"><div className="ws-card-heading"><h2>Forecast timeline</h2><span>{forecast.timezone}</span></div>
        <div className="planner-switch" aria-label="Forecast time">
          {[['now','Now'],['+3','+3 hours'],['+6','+6 hours'],['+12','+12 hours'],[forecast.daily[1]?.time,'Tomorrow']].map(([id,text])=>
            id&&<Button key={text} disabled={!selectForecast(forecast,id)} aria-pressed={selection===id} onClick={()=>setSelection(id)}>{text}</Button>)}
        </div>
        <div className="weather-days" aria-label="Seven-day forecast">{forecast.daily.map(item=>{
          const daily=condition(item.weather_code,1),DailyIcon=daily.effect?icons[daily.effect]:Cloud;
          return <button key={item.time} type="button" aria-pressed={selection===item.time} onClick={()=>setSelection(item.time)}>
            <strong>{dateLabel(item.time)}</strong><DailyIcon size={23}/><span>{measure(item.temperature_2m_max,'°')} / {measure(item.temperature_2m_min,'°')}</span>
            <small>{measure(item.precipitation_probability_max,'%')} rain chance</small></button>;
        })}</div>
      </section>
      <Advisories point={point} data={request.data!}/>
      <WeatherBoundary label="Weather charts">
        <Suspense fallback={<p>Loading weather charts…</p>}><Charts points={chartPoints}/></Suspense>
      </WeatherBoundary>
    </>}
    <p className="planner-note">Weather models by <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>.
      {geographic&&<> Locality by <a href="https://www.geoapify.com/" target="_blank" rel="noreferrer">Geoapify</a> and <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>.</>}</p>
  </div>;
}

function Advisories({point,data}:{point?:Point;data:WeatherResponse}) {
  const limits=data.thresholds;
  const rainy=point?.precipitation_probability!=null&&point.precipitation_probability>=limits.rain;
  const windy=point?.wind_gusts_10m!=null&&point.wind_gusts_10m>=limits.wind;
  const dry=point?.soil_moisture_3_to_9cm!=null&&point.soil_moisture_3_to_9cm<limits.dry;
  const frost=point?.temperature_2m!=null&&point.temperature_2m<=limits.frost;
  const heat=point?.temperature_2m!=null&&point.temperature_2m>=limits.heat;
  const cards=[
    ['Irrigation',rainy?'Rain is likely. Check field moisture and rainfall before irrigating.':dry?'The model estimates low moisture. Verify soil conditions in the field.':'Check soil moisture and crop demand before deciding on irrigation.'],
    ['Pesticide spraying',rainy||windy?'Forecast rain or gusts may affect spraying. Review the product label and field conditions.':'Check wind and product label restrictions before spraying.'],
    ['Fertilizer application',rainy?'Rain may increase runoff risk. Check timing, soil and product guidance.':'Check the crop plan and field moisture before applying fertilizer.'],
    ['Planting',frost||dry||heat?'Model conditions suggest possible establishment stress. Check soil and crop-specific guidance.':'Confirm soil conditions and crop-specific planting requirements.'],
    ['Harvesting',rainy||frost||windy?'Review potential harvest disruption and storage conditions.':'Confirm field access, maturity and storage readiness.'],
  ];
  return <section className="ws-card weather-advice"><h2>Agricultural advisories</h2><p>Decision support based on the selected model time. Verify field conditions before acting.</p>
    {data.alerts.length>0&&<ul className="weather-alerts">{data.alerts.map(alert=><li key={alert.activityId+alert.event}>
      <Link to={'/dashboard/activity?activity='+alert.activityId}>{alert.title} · {alert.kind} · {alert.time.replace('T',' ')}</Link></li>)}</ul>}
    <div>{cards.map(([title,body])=><article key={title}><h3>{title}</h3><p>{body}</p></article>)}</div>
  </section>;
}
