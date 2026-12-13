
import { createContext,useContext,useEffect,useRef,useState } from 'react';
import type { ReactNode } from 'react';
import axios from 'axios';
import { accountApi } from '../auth/supabase';
import { recordError } from '../farms/records';

export type Chat={id:string;farmId:string|null;page:string;title:string;updatedAt:string};
export type GroundedChart={type:'bar'|'line'|'pie';title:string;unit:string;points:{name:string;value:number}[]};
type Message={id:string;role:'user'|'assistant';content:string;createdAt:string;grounding?:{chart?:GroundedChart}};
type StreamEvent={type:'delta';text:string}|{type:'done'}|{type:'error';message:string};
const api='/copilot/conversations';
function errorText(error:unknown) {
  if(axios.isAxiosError(error)) {
    if(error.response?.status===429) return 'Copilot is rate limited right now. Try again shortly.';
    if(error.response?.status===503) return 'Copilot is temporarily unavailable. You can try again from this conversation.';
  }
  return recordError(error);
}

function useChatState(farmId:string|undefined,page:string) {
  const [chats,setChats]=useState<Chat[]>([]);
  const [active,setActive]=useState<Chat>();
  const [messages,setMessages]=useState<Message[]>([]);
  const [draft,setDraft]=useState('');
  const [images,setImages]=useState<File[]>([]);
  const [generating,setGenerating]=useState(false);
  const [listBusy,setListBusy]=useState(true);
  const [error,setError]=useState('');
  const [search,setSearch]=useState('');
  const [revision,update]=useState(0);
  const task=useRef<AbortController|null>(null);
  const selection=useRef(0);
  const activeId=useRef<string|undefined>(undefined);

  useEffect(()=>{
    const abort=new AbortController();
    const timer=window.setTimeout(()=>{
      setListBusy(true);
      void accountApi.get<Chat[]>(api,{signal:abort.signal,params:{search:search.trim() || undefined}}).then(({data})=>{
        if(!abort.signal.aborted) setChats(data);
      }).catch(failure=>{if(!abort.signal.aborted) setError(errorText(failure));})
        .finally(()=>{if(!abort.signal.aborted) setListBusy(false);});
    },search?220:0);
    return ()=>{abort.abort();window.clearTimeout(timer);};
  },[revision,search]);
  useEffect(()=>()=>{task.current?.abort();selection.current++;},[]);
  useEffect(()=>{
    newChat();setSearch('');
  },[farmId]);

  function newChat() {
    task.current?.abort();task.current=null;selection.current++;activeId.current=undefined;
    setActive(undefined);setMessages([]);setDraft('');setImages([]);setGenerating(false);setError('');
  }
  async function read(id:string) {
    const mark=selection.current;
    const {data}=await accountApi.get<Chat & {messages:Message[]}>(api+'/'+id);
    if(mark===selection.current && id===activeId.current) {
      setActive(data);setMessages(data.messages);
    }
  }
  async function select(chat:Chat) {
    newChat();activeId.current=chat.id;setActive(chat);
    try {await read(chat.id);}catch(failure){if(activeId.current===chat.id)setError(errorText(failure));}
  }
  async function rename(chat:Chat,title:string) {
    try {
      await accountApi.patch(api+'/'+chat.id,{title});
      if(activeId.current===chat.id) setActive(value=>value?{...value,title}:value);
      update(value=>value+1);return true;
    } catch(failure){setError(errorText(failure));return false;}
  }
  async function remove(chat:Chat) {
    try {
      if(activeId.current===chat.id) task.current?.abort();
      await accountApi.delete(api+'/'+chat.id);
      if(activeId.current===chat.id) newChat();
      update(value=>value+1);return true;
    } catch(failure){setError(errorText(failure));return false;}
  }
  async function send(question?:string,regenerate=false) {
    const text=(question ?? draft).trim();
    const photos=regenerate?[]:images;
    if(task.current || (!regenerate&&!text&&!photos.length))return;
    const abort=new AbortController();
    task.current=abort;setGenerating(true);setError('');
    let id=active?.id;
    const mark=selection.current;
    const responseId=crypto.randomUUID();
    try {
      if(!id) {
        const {data}=await accountApi.post<Chat>(api,{farmId,page},{signal:abort.signal});
        if(abort.signal.aborted)return;
        id=data.id;activeId.current=id;setActive(data);
      }
      const now=new Date().toISOString();
      setDraft('');
      if(photos.length)setImages([]);
      setMessages(previous=>[...(regenerate
        ? previous.at(-1)?.role==='assistant'?previous.slice(0,-1):previous
        : [...previous,{id:crypto.randomUUID(),role:'user' as const,content:text||'Analyze the attached crop photos.',createdAt:now}]),
        {id:responseId,role:'assistant',content:'',createdAt:now}]);
      let payload:FormData|{text?:string;regenerate:boolean;page:string};
      if(photos.length){
        const form=new FormData();if(text)form.set('text',text);
        form.set('page',page);photos.forEach(photo=>form.append('images',photo));
        payload=form;
      } else payload={text:regenerate?undefined:text,regenerate,page};
      const {data:stream}=await accountApi.post<ReadableStream<Uint8Array>>(api+'/'+id+'/stream',payload,
        {adapter:'fetch',responseType:'stream',timeout:0,signal:abort.signal});
      const reader=stream.getReader();
      const decode=new TextDecoder();
      let buffer='',done=false;
      try {
        for(;;) {
          const next=await reader.read();
          buffer+=decode.decode(next.value,{stream:!next.done});
          const lines=buffer.split('\n');
          buffer=lines.pop() ?? '';
          for(const line of lines) {
            if(!line.trim()||abort.signal.aborted)continue;
            const data=JSON.parse(line) as StreamEvent;
            if(data.type==='error') throw new Error(data.message);
            if(data.type==='done') done=true;
            if(data.type==='delta') setMessages(previous=>previous.map(message=>message.id===responseId
              ?{...message,content:message.content+data.text}:message));
          }
          if(next.done)break;
        }
      } finally {await reader.cancel().catch(()=>undefined);}
      if(!done&&!abort.signal.aborted)throw new Error('The reply ended early. Try regenerating it.');
    } catch(failure) {
      if(!abort.signal.aborted&&selection.current===mark){
        if(photos.length)setImages(photos);
        setError(errorText(failure));
      }
    } finally {
      if(task.current===abort) {
        if(id) await read(id).catch(()=>undefined);
        if(task.current===abort) {
          task.current=null;setGenerating(false);update(current=>current+1);
        }
      }
    }
  }
  return {chats,active,messages,draft,setDraft,images,setImages,search,setSearch,generating,listBusy,error,setError,newChat,select,rename,remove,send,stop:()=>task.current?.abort()};
}

type ChatState=ReturnType<typeof useChatState>;
const Context=createContext<ChatState|null>(null);
export function CopilotProvider({farmId,page,children}:{farmId?:string;page:string;children:ReactNode}) {
  const value=useChatState(farmId,page);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useChat() {
  const value=useContext(Context);
  if(!value)throw new Error('Copilot workspace unavailable.');
  return value;
}
