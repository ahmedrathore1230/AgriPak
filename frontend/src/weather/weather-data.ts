
import type { WeatherEffect } from '../farms/weather-pattern';

export type Point = {time:string;temperature_2m?:number|null;apparent_temperature?:number|null;relative_humidity_2m?:number|null;
  precipitation?:number|null;rain?:number|null;cloud_cover?:number|null;surface_pressure?:number|null;
  wind_speed_10m?:number|null;wind_direction_10m?:number|null;wind_gusts_10m?:number|null;weather_code?:number|null;is_day?:number|null;
  precipitation_probability?:number|null;soil_temperature_0cm?:number|null;soil_moisture_3_to_9cm?:number|null;
  shortwave_radiation?:number|null;et0_fao_evapotranspiration?:number|null};
export type Day = {time:string;temperature_2m_min?:number|null;temperature_2m_max?:number|null;precipitation_probability_max?:number|null;
  precipitation_sum?:number|null;weather_code?:number|null;sunrise:string|null;sunset:string|null};
export type Forecast = {current:Point;hourly:Point[];daily:Day[];timezone:string;offset:number;interval:number};
export type Limits = {rain:number;wind:number;frost:number;heat:number;dry:number};
export interface WeatherResponse {
  site:{farmName:string;fieldId?:string;fieldName?:string;district?:string;province?:string;latitude?:number;longitude?:number};
  weather:Forecast|null;location?:{locality?:string;district?:string;province?:string;country?:string};thresholds:Limits;
  updatedAt?:string;forecastAt?:string;stale?:boolean;refreshLimited?:boolean;
  alerts:{event:string;time:string;title:string;activityId:string;kind:string}[];
}

export const measure = (value:number|null|undefined,unit='',digits=0) => value==null?'—':value.toLocaleString(undefined,{maximumFractionDigits:digits})+unit;
const epoch = (local:string) => Date.parse(local+'Z');
const dayName = new Intl.DateTimeFormat(undefined,{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'});
export const dateLabel = (day:string) => dayName.format(epoch(day+'T00:00'));
export const clockLabel = (time?:string|null) => time?.slice(11,16) || '—';

export function selectForecast(forecast:Forecast,selection:string):Point|undefined {
  if(selection==='now') return forecast.current;
  if(selection.startsWith('+')) {
    const target=epoch(forecast.current.time)+Number(selection.slice(1))*3600000;
    return forecast.hourly.find(item=>epoch(item.time)>=target);
  }
  const hours=forecast.hourly.filter(item=>item.time.startsWith(selection));
  const first = hours.find(item=>item.time.slice(11)>='12:00');
  return first ?? hours[0];
}
export function condition(code?:number|null,day?:number|null):{text:string;effect:WeatherEffect|null} {
  if(code==null) return {text:'Condition unavailable',effect:null};
  if(code>=95) return {text:'Thunderstorms',effect:'storm'};
  if([71,73,75,77,85,86].includes(code)) return {text:'Snow',effect:'snow'};
  if(code>=51) return {text:code<60?'Drizzle':'Rain',effect:'rain'};
  if(code===45||code===48) return {text:'Fog',effect:'fog'};
  if(code>=2) return {text:code>=3?'Overcast':'Partly cloudy',effect:'cloud'};
  return {text:day===0?'Clear night':'Clear',effect:day===0?'night':'sun'};
}
export function agriculturalEffect(point:Point,l:Limits):WeatherEffect|null {
  const base=condition(point.weather_code,point.is_day).effect;
  if(base==='storm'||base==='rain'||base==='snow'||base==='fog') return base;
  if(point.temperature_2m!=null && point.temperature_2m<=l.frost) return 'frost';
  if(point.temperature_2m!=null && point.temperature_2m>=l.heat) return 'heat';
  if(point.wind_speed_10m!=null && point.wind_speed_10m>=l.wind && point.wind_direction_10m!=null) return 'wind';
  if(point.soil_moisture_3_to_9cm!=null && point.soil_moisture_3_to_9cm<l.dry) return 'dry';
  return base;
}
export const effects:Record<WeatherEffect,string> = {sun:'Sunlight',rain:'Forecast rain',storm:'Forecast storms',cloud:'Cloud cover',
  fog:'Forecast fog',wind:'Wind direction',heat:'High heat',dry:'Estimated dry soil',frost:'Modelled frost risk',night:'Clear night',snow:'Forecast snow'};
