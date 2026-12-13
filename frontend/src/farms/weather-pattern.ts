
import type { Map } from 'maplibre-gl';

export type WeatherEffect = 'sun'|'rain'|'storm'|'cloud'|'fog'|'wind'|'heat'|'dry'|'frost'|'night'|'snow';
export type WeatherLayer = {fieldId:string;effect:WeatherEffect;direction?:number|null};
const tint:Record<WeatherEffect,string>={sun:'#f8cd59',rain:'#456f92',storm:'#26324a',cloud:'#8494a2',fog:'#cbd6d8',
  wind:'#5f9b91',heat:'#e27b39',dry:'#c4965f',frost:'#a1d8e8',night:'#24365f',snow:'#bddded'};
export const weatherTint = tint;
const layer='weather-pattern', texture='weather-texture';

export function installWeatherPattern(map:Map,weather:WeatherLayer,reduced:boolean) {
  const canvas=document.createElement('canvas');
  canvas.width=96;canvas.height=96;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx) return;
  const {effect}=weather;
  const color=tint[effect];
  let animation=0,last=-100;
  let removed=false;
  const stop = () => { removed=true;cancelAnimationFrame(animation); };
  map.once('remove',stop);
  const still=effect==='dry'||effect==='frost';
  function draw(ms:number) {
    if(!ctx) return;
    const t=reduced?0:ms/1000;
    ctx.clearRect(0,0,96,96);
    ctx.fillStyle=color;
    ctx.globalAlpha=effect==='night'||effect==='storm'?.43:.25;
    ctx.fillRect(0,0,96,96);
    ctx.globalAlpha=1;
    if(effect==='dry'||effect==='frost') {
      ctx.strokeStyle=effect==='dry'?'#79533099':'#eefaffbb';
      ctx.lineWidth=1.3;
      for(let row=0;row<3;row++) {
        ctx.beginPath();ctx.moveTo(0,row*32+8);
        for(let i=0;i<7;i++) ctx.lineTo(i*16,row*32+8+(i%2?9:0));
        ctx.stroke();
      }
      for(let i=1;i<6;i++) {
        ctx.beginPath();ctx.moveTo(i*16,0);ctx.lineTo(i*16-4,24);ctx.lineTo(i*16+2,54);ctx.lineTo(i*16,96);ctx.stroke();
      }
    } else if(effect==='cloud'||effect==='fog') {
      for(let i=0;i<4;i++) {
        const x=(i*31+t*(effect==='fog'?5:9))%96;
        const y=12+i*24;
        for(const wrap of [-96,0,96]) {
          const gradient=ctx.createRadialGradient(x+wrap,y,1,x+wrap,y,28);
          gradient.addColorStop(0,effect==='fog'?'#e9f2f1aa':'#f4f8fcbb');gradient.addColorStop(1,'#ffffff00');
          ctx.fillStyle=gradient;ctx.fillRect(x+wrap-28,y-28,56,56);
        }
      }
    } else if(effect==='rain'||effect==='storm'||effect==='wind'||effect==='snow') {
      const angle=((weather.direction ?? 285)+180)*Math.PI/180;
      const dx=effect==='wind'?Math.sin(angle):effect==='snow'?7:18;
      const dy=effect==='wind'?-Math.cos(angle):effect==='snow'?20:72;
      ctx.strokeStyle=effect==='rain'||effect==='storm'?'#d2edffcf':'#ffffffb8';
      ctx.fillStyle=ctx.strokeStyle;ctx.lineWidth=1.3;
      const length=effect==='wind'?19:11;
      for(let i=0;i<13;i++) {
        const speed=effect==='wind'?41:1;
        const x=((i*29+t*dx*speed)%96+96)%96,y=((i*47+t*dy*speed)%96+96)%96;
        ctx.beginPath();
        if(effect==='snow') {ctx.arc(x,y,1.6,0,2*Math.PI);ctx.fill();}
        else {const magnitude=Math.hypot(dx,dy)||1;ctx.moveTo(x,y);ctx.lineTo(x+length*dx/magnitude,y+length*dy/magnitude);ctx.stroke();}
      }
      if(effect==='storm'&&!reduced&&(t%12)>11.86) {ctx.fillStyle='#ffffff34';ctx.fillRect(0,0,96,96);}
    } else {
      ctx.fillStyle=effect==='night'?'#ede7bb':'#ffe39b';ctx.strokeStyle=ctx.fillStyle;ctx.lineWidth=1.6;
      if(effect==='night') {
        ctx.beginPath();ctx.arc(45,45,12,0,2*Math.PI);ctx.fill();
        ctx.globalCompositeOperation='destination-out';ctx.beginPath();ctx.arc(51,41,10,0,2*Math.PI);ctx.fill();
        ctx.globalCompositeOperation='source-over';
        for(const [x,y] of [[20,21],[73,27],[62,72]]) {ctx.beginPath();ctx.arc(x,y,1.5,0,2*Math.PI);ctx.fill();}
      } else {
        ctx.beginPath();ctx.arc(48,48,9+(effect==='heat'?Math.sin(t)*2:0),0,2*Math.PI);ctx.fill();
        for(let i=0;i<8;i++) {
          const angle=i*Math.PI/4+t*.18;
          ctx.beginPath();ctx.moveTo(48+12*Math.sin(angle),48+12*Math.cos(angle));
          ctx.lineTo(48+17*Math.sin(angle),48+17*Math.cos(angle));ctx.stroke();
        }
      }
    }
  }
  draw(0);
  map.addImage(texture,ctx.getImageData(0,0,96,96),{pixelRatio:2});
  map.addLayer({id:layer,type:'fill',source:'fields',filter:['==',['get','fieldId'],weather.fieldId],
    paint:{'fill-pattern':texture,'fill-opacity':.9}},'field-line');
  function frame(now:number) {
    if(now-last>=83 && ctx && map.hasImage(texture)) {
      last=now;draw(now);map.updateImage(texture,ctx.getImageData(0,0,96,96));
    }
    animation=requestAnimationFrame(frame);
  }
  if(!reduced&&!still) animation=requestAnimationFrame(frame);
  return ()=>{
    cancelAnimationFrame(animation);
    if(removed) return;
    map.off('remove',stop);
    if(map.getLayer(layer)) map.removeLayer(layer);
    if(map.hasImage(texture)) map.removeImage(texture);
  };
}
