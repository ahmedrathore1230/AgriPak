
import { Injectable } from '@nestjs/common';
import { forecastUrl, parseForecast } from './weather-model.js';
import type { WeatherForecast } from './weather-model.js';

const minute = 60000;
export type Snapshot = {forecast:WeatherForecast;currentAt:number;forecastAt:number};
export type CachedWeather = {snapshot:Snapshot;stale:boolean;refreshLimited:boolean};
export type Location = {locality?:string;district?:string;province?:string;country?:string};
type Entry = {snapshot?:Snapshot;pending?:Promise<Snapshot>;manual?:number;failed?:number};

@Injectable()
export class WeatherCache {
  private readonly locations = new Map<string,Entry>();
  private readonly resolved = new Map<string,{value?:Location;pending?:Promise<Location|undefined>;retryAt:number}>();
  private geocodeAt = 0;

  async weather(key:string,latitude:number,longitude:number,stored?:Snapshot,manual=false):Promise<CachedWeather> {
    let entry = this.locations.get(key);
    if (!entry) {
      const evict = this.locations.size>=128 && [...this.locations].find(([,item])=>!item.pending);
      if (evict) this.locations.delete(evict[0]);
      entry = {snapshot:stored};
      this.locations.set(key,entry);
    }
    const now = Date.now();
    const refreshLimited = Boolean(manual && entry.manual && now-entry.manual<5*minute);
    if (manual && !refreshLimited) entry.manual=now;
    const full = !entry.snapshot || now-entry.snapshot.forecastAt>=60*minute;
    const needsRefresh = full || !entry.snapshot || now-entry.snapshot.currentAt>=30*minute || (manual&&!refreshLimited);
    const stale = () => Boolean(entry.snapshot && (now-entry.snapshot.currentAt>=30*minute || now-entry.snapshot.forecastAt>=60*minute));
    if (entry.failed && now-entry.failed<2*minute) {
      if (!entry.snapshot) throw new Error('Weather provider temporarily unavailable.');
      return {snapshot:entry.snapshot,stale:true,refreshLimited};
    }
    if (entry.pending || needsRefresh) {
      const state = entry;
      state.pending ??= this.fetch(latitude,longitude,full,state.snapshot).then(snapshot=>{
        state.snapshot=snapshot;state.failed=undefined;return snapshot;
      }).catch(error=>{state.failed=Date.now();throw error;}).finally(()=>{state.pending=undefined;});
      try { return {snapshot:await state.pending,stale:false,refreshLimited}; }
      catch {
        if (!state.snapshot) throw new Error('Weather provider temporarily unavailable.');
        return {snapshot:state.snapshot,stale:true,refreshLimited};
      }
    }
    return {snapshot:entry.snapshot!,stale:stale(),refreshLimited};
  }

  private async fetch(latitude:number,longitude:number,full:boolean,previous?:Snapshot):Promise<Snapshot> {
    const url = forecastUrl(latitude,longitude,full);
    for (let attempt=0;attempt<2;attempt++) {
      let response:Response;
      try { response=await fetch(url,{signal:AbortSignal.timeout(6500)}); }
      catch (error) { if (attempt===0) continue;throw error; }
      if (response.status>=500 && attempt===0) continue;
      if (!response.ok) throw new Error('Open-Meteo request failed.');
      const forecast = parseForecast(await response.json(),previous?.forecast,full);
      const now = Date.now();
      return {forecast,currentAt:now,forecastAt:full?now:previous!.forecastAt};
    }
    throw new Error('Open-Meteo unavailable.');
  }

  async location(latitude:number,longitude:number,apiKey?:string,stored?:Location):Promise<Location|undefined> {
    if (stored || !apiKey) return stored;
    const lat=latitude.toFixed(3),lon=longitude.toFixed(3),key=lat+','+lon;
    const now=Date.now();
    const existing=this.resolved.get(key);
    if (existing?.pending || existing?.value || (existing && existing.retryAt>now)) return existing.pending ?? existing.value;
    if (now-this.geocodeAt<1100) return undefined;
    this.geocodeAt=now;
    if(this.resolved.size>=128) {
      const oldest=[...this.resolved].find(([,item])=>!item.pending);
      if(oldest) this.resolved.delete(oldest[0]);
    }
    const cell:{value?:Location;pending?:Promise<Location|undefined>;retryAt:number}={retryAt:now+30*minute};
    const query=new URLSearchParams({lat,lon,format:'json',lang:'en',apiKey});
    cell.pending=fetch('https://api.geoapify.com/v1/geocode/reverse?'+query,{signal:AbortSignal.timeout(4500)})
      .then(async response=>{
        if(!response.ok) return undefined;
        const result=(await response.json())?.results?.[0];
        if(!result) return undefined;
        const optional=(...values:unknown[])=>values.find(value=>typeof value==='string' && value.length>0) as string|undefined;
        const value={locality:optional(result.village,result.town,result.city,result.suburb),district:optional(result.county,result.district),
          province:optional(result.state),country:optional(result.country)};
        if(Object.values(value).some(Boolean)) cell.value=value;
        return cell.value;
      }).catch(()=>undefined).finally(()=>{cell.pending=undefined;});
    this.resolved.set(key,cell);
    return cell.pending;
  }
}
