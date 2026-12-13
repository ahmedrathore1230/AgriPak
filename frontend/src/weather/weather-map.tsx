
import { useState } from 'react';
import { VisionMap } from '../farms/vision-map';
import type { FieldRecord } from '../farms/records';
import type { WeatherLayer } from '../farms/weather-pattern';
import type { ActiveCrop } from '../planning/planning-data';
import '../farms/farm-workspace.css';

const noop=()=>{};
export default function FarmWeatherMap({fields,selected,onPick,weather,crops}:{
  fields:FieldRecord[]|null;selected?:FieldRecord;onPick:(id:string)=>void;weather?:WeatherLayer;crops?:ActiveCrop[];
}) {
  const [error,setError]=useState('');
  return <><VisionMap fields={fields} selected={selected} onPick={onPick} activeCrops={crops} weather={weather}
    edit={null} onDraft={noop} onError={setError} onReady={noop} claims={[]} overlaps={[]} onBounds={noop} onClaim={noop} onSketch={noop}/>
    {error&&<p role="status">{error}</p>}</>;
}
