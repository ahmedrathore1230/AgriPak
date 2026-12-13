
import {useEffect,useRef,useState} from 'react';
import type {DragEvent} from 'react';
import {Paperclip,X} from 'lucide-react';
import {Button} from '../ui/workspace-ui';

export function mergeImages(previous:File[],incoming:File[]) {
  if(incoming.some(file=>!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size===0||file.size>4*1024*1024))
    throw new Error('Use JPEG, PNG or WebP images up to 4 MB each.');
  const distinct=[...new Map([...previous,...incoming].map(file=>[file.name+':'+file.size+':'+file.lastModified,file])).values()];
  if(distinct.length>3)throw new Error('Attach up to three crop images.');
  return distinct;
}
function Preview({file,remove,disabled}:{file:File;remove:()=>void;disabled?:boolean}) {
  const [url,setUrl]=useState('');
  useEffect(()=>{const blob=URL.createObjectURL(file);setUrl(blob);return ()=>URL.revokeObjectURL(blob);},[file]);
  return <li>{url&&<img src={url} alt={file.name}/>}<Button disabled={disabled} onClick={remove} aria-label={'Remove '+file.name}><X size={14}/></Button></li>;
}
export function ImagePreviews({files,onChange,disabled}:{files:File[];onChange:(files:File[])=>void;disabled?:boolean}) {
  return files.length>0?<ul className="crop-previews">{files.map((file,index)=><Preview key={file.name+file.lastModified}
    file={file} remove={()=>onChange(files.filter((_,position)=>position!==index))} disabled={disabled}/>)}</ul>:null;
}
export function ImageSelect({add,disabled,compact=false}:{add:(files:File[])=>void;disabled?:boolean;compact?:boolean}) {
  const input=useRef<HTMLInputElement>(null);
  return <>
    <input ref={input} hidden type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={event=>{
      add(Array.from(event.currentTarget.files??[]));event.currentTarget.value='';
    }}/>
    <Button aria-label="Attach crop photos" title="Attach crop photos" disabled={disabled} onClick={()=>input.current?.click()}>
      <Paperclip size={17}/>{!compact&&'Select crop photos'}
    </Button>
  </>;
}
export function dropCropImages(event:DragEvent,add:(files:File[])=>void,disabled?:boolean) {
  if(!event.dataTransfer.types.includes('Files'))return;
  event.preventDefault();
  if(!disabled)add(Array.from(event.dataTransfer.files));
}
