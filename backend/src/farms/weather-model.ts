
export const currentVars = ['temperature_2m','apparent_temperature','relative_humidity_2m','precipitation','rain','cloud_cover','surface_pressure',
  'wind_speed_10m','wind_direction_10m','wind_gusts_10m','weather_code','is_day'] as const;
export const hourlyVars = [...currentVars,'precipitation_probability','soil_temperature_0cm','soil_moisture_3_to_9cm',
  'shortwave_radiation','et0_fao_evapotranspiration'] as const;
const dailyVars = ['temperature_2m_min','temperature_2m_max','precipitation_probability_max','precipitation_sum',
  'weather_code','sunrise','sunset','wind_speed_10m_max','shortwave_radiation_sum','et0_fao_evapotranspiration'] as const;
type Measure = typeof hourlyVars[number];
export type Point = {time:string} & Partial<Record<Measure,number|null>>;
export type Day = {time:string;sunrise:string|null;sunset:string|null} & Partial<Record<Exclude<typeof dailyVars[number],'sunrise'|'sunset'>,number|null>>;
export interface WeatherForecast { current:Point; hourly:Point[]; daily:Day[]; timezone:string; offset:number; interval:number }

function object(value:unknown):Record<string,unknown> {
  return value && typeof value==='object' && !Array.isArray(value)?value as Record<string,unknown>:{};
}
const numeric = (value:unknown) => typeof value==='number' && Number.isFinite(value)?value:null;
const localDate = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?$/;
const time = (value:unknown) => typeof value==='string' && localDate.test(value) && Number.isFinite(Date.parse(value+'Z'))?value:null;
const column = (section:Record<string,unknown>,name:string,index:number) => {
  const values = section[name];
  return Array.isArray(values)?values[index]:null;
};
function series(section:Record<string,unknown>,length:number) {
  return Array.isArray(section.time)?section.time.slice(0,length):[];
}
export function forecastUrl(latitude:number,longitude:number,full:boolean) {
  const query = new URLSearchParams({latitude:String(latitude),longitude:String(longitude),timezone:'auto',
    temperature_unit:'celsius',wind_speed_unit:'kmh',precipitation_unit:'mm',current:currentVars.join(',')});
  if (full) {
    query.set('forecast_days','7');
    query.set('hourly',hourlyVars.join(','));
    query.set('daily',dailyVars.join(','));
  }
  return 'https://api.open-meteo.com/v1/forecast?'+query;
}
export function parseForecast(payload:unknown,previous?:WeatherForecast,full=true):WeatherForecast {
  const data = object(payload), current = object(data.current), hourly = object(data.hourly), daily = object(data.daily);
  const observed = time(current.time), offset = numeric(data.utc_offset_seconds);
  if (!observed || offset===null || Math.abs(offset)>50400 || typeof data.timezone!=='string') throw new Error('Invalid current weather response.');
  const hours:Point[] = full?series(hourly,168).flatMap((value,index)=>{
    const stamp = time(value);
    return stamp?[{time:stamp,...Object.fromEntries(hourlyVars.map(name=>[name,numeric(column(hourly,name,index))]))}]:[];
  }):previous?.hourly ?? [];
  const days:Day[] = full?series(daily,7).flatMap((value,index)=>{
    const stamp = time(value);
    return stamp?[{time:stamp,...Object.fromEntries(dailyVars.map(name=>[name,numeric(column(daily,name,index))])),
      sunrise:time(column(daily,'sunrise',index)),sunset:time(column(daily,'sunset',index))}]:[];
  }):previous?.daily ?? [];
  if (full && (!hours.length || !days.length)) throw new Error('Invalid forecast response.');
  return {current:{time:observed,...Object.fromEntries(currentVars.map(name=>[name,numeric(current[name])]))},
    hourly:hours,daily:days,timezone:data.timezone,offset,interval:numeric(current.interval) ?? 900};
}
export const weatherEpoch = (stamp:string,offset:number) => Date.parse(stamp+'Z')-offset*1000;
export interface Thresholds {rain:number;wind:number;frost:number;heat:number;dry:number}
export const defaultThresholds:Thresholds = {rain:60,wind:25,frost:2,heat:38,dry:.15};
const relevant:Record<string,string[]> = {
  irrigation:['rain','heat','dry'],pesticide:['rain','wind','heat'],fertilizer:['rain','wind'],planting:['rain','frost','dry','heat'],
  harvest:['rain','wind','frost','heat'],
};
export const eventLabels:Record<string,string> = {rain:'Forecast rain',wind:'Strong winds',frost:'Frost risk',heat:'High heat',dry:'Estimated low soil moisture'};
export function risks(points:Point[],kind:string,limits:Thresholds) {
  const signal = (point:Point,event:string):boolean=>{
    switch(event) {
      case 'rain': return point.precipitation_probability!=null && point.precipitation_probability>=limits.rain;
      case 'wind': return [point.wind_speed_10m,point.wind_gusts_10m].some(value=>value!=null && value>=limits.wind);
      case 'frost': return point.temperature_2m!=null && point.temperature_2m<=limits.frost;
      case 'heat': return point.temperature_2m!=null && point.temperature_2m>=limits.heat;
      case 'dry': return point.soil_moisture_3_to_9cm!=null && point.soil_moisture_3_to_9cm<limits.dry;
      default: return false;
    }
  };
  return (relevant[kind] ?? []).flatMap(event=>{
    const point = points.find(item=>signal(item,event));
    return point?[{event,time:point.time,title:eventLabels[event]}]:[];
  });
}
