
import { lazy,Suspense,useLayoutEffect,useRef,useState } from 'react';
import { Link,useOutletContext } from 'react-router';
import { ArrowUp,CloudSun,Copy,Expand,Leaf,Minimize2,PanelLeftClose,PanelLeftOpen,Pencil,Plus,RotateCcw,Sprout,Square,Tractor,Trash2,TrendingUp,Wallet,X } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Brand } from '../ui/brand';
import { Button,Field,Modal } from '../ui/workspace-ui';
import type { Workspace } from '../pages/workspace';
import { useChat } from './chat-state';
import type { Chat } from './chat-state';
import './copilot.css';
import {dropCropImages,ImagePreviews,ImageSelect,mergeImages} from './crop-attachments';
const GroundedChart=lazy(()=>import('./grounded-chart'));
const CropWorkbench=lazy(()=>import('./crop-workbench'));

const suggestions=[
  {title:'Farm analysis',prompt:'What should I review for a weekly farm operations check?',icon:Sprout},
  {title:'Revenue growth',prompt:'What are practical ways a wheat farm can grow revenue?',icon:TrendingUp},
  {title:'Profitability',prompt:'How do I compare the profitability of two crops?',icon:Wallet},
  {title:'Weather and irrigation',prompt:'How should I use a seven-day weather forecast to plan irrigation?',icon:CloudSun},
  {title:'Crop health',prompt:'What should I record when scouting crops for symptoms?',icon:Leaf},
  {title:'Yield estimation',prompt:'How can I estimate wheat yield from field sampling?',icon:Sprout},
  {title:'Resource optimization',prompt:'How can I plan equipment and input use to reduce avoidable costs?',icon:Tractor},
];
const pagePrompts:Record<string,number[]>={weather:[3,4],finances:[2,1],equipment:[6,2],inventory:[6,2],crops:[4,5],harvest:[5,1],activity:[0,3]};
const formatDay=new Intl.DateTimeFormat(undefined,{dateStyle:'medium'});
function groupDay(value:string) {
  const date=new Date(value);
  const today=new Date();
  if(date.toDateString()===today.toDateString())return 'Today';
  today.setDate(today.getDate()-1);
  return date.toDateString()===today.toDateString()?'Yesterday':formatDay.format(date);
}

export default function CopilotPage() {
  const {profile,selected}=useOutletContext<Workspace>();
  const chat=useChat();
  const [mode,setMode]=useState<'copilot'|'disease'|'yield'>('copilot');
  const [collapsed,setCollapsed]=useState(false);
  const [drawer,setDrawer]=useState(false);
  const [dark,setDark]=useState(()=>localStorage.getItem('agripak-copilot-theme')==='dark');
  return <section className="copilot copilot-workspace" data-dark={dark} data-history-collapsed={collapsed||mode!=='copilot'}>
    {mode==='copilot'&&!collapsed&&<aside className="copilot-history-desktop"><History farmId={selected?.id} close={()=>setCollapsed(true)}/></aside>}
    <div className="copilot-main"><div>
      <header className="copilot-top"><div>
        {mode==='copilot'&&<><Button className="copilot-desktop-toggle" aria-label={collapsed?'Expand conversation history':'Collapse conversation history'}
          onClick={()=>setCollapsed(!collapsed)}>{collapsed?<PanelLeftOpen size={18}/>:<PanelLeftClose size={18}/>}</Button>
        <Button className="copilot-mobile-toggle" aria-label="Open conversation history" onClick={()=>setDrawer(true)}><PanelLeftOpen size={18}/></Button></>}
        <div><strong>AgriPak Copilot</strong><small>{selected?.name ?? 'General agriculture'}</small></div>
      </div><Button onClick={()=>{localStorage.setItem('agripak-copilot-theme',dark?'light':'dark');setDark(!dark);}}>{dark?'Light mode':'Dark mode'}</Button></header>
      <nav className="crop-mode-tabs" aria-label="Crop Intelligence modes">
        {([['copilot','Copilot'],['disease','Disease Analysis'],['yield','Yield Prediction']] as const).map(([id,label])=>
          <Button key={id} aria-pressed={mode===id} onClick={()=>setMode(id)}>{label}</Button>)}
      </nav></div>
      {mode==='copilot'?<ChatBody name={profile.displayName.split(' ')[0]} farm={selected?.name}/>:
        <div className="copilot-message-scroll"><Suspense fallback={<p>Loading…</p>}><CropWorkbench key={mode} mode={mode}/></Suspense></div>}
    </div>
    <Modal title="Conversation history" open={drawer} onClose={()=>setDrawer(false)}>
      <div className="copilot copilot-drawer" data-dark={dark}><History farmId={selected?.id} close={()=>setDrawer(false)} drawer/></div>
    </Modal>
    {chat.error&&<p className="sr-only" aria-live="polite">{chat.error}</p>}
  </section>;
}

function History({farmId,close,drawer=false}:{farmId?:string;close:()=>void;drawer?:boolean}) {
  const chat=useChat();
  const [editing,setEditing]=useState<{chat:Chat;kind:'rename'|'delete'}>();
  const [title,setTitle]=useState('');
  const [busy,setBusy]=useState(false);
  const entries=chat.chats.filter(item=>(item.farmId ?? undefined)===farmId);
  const groups=new Map<string,Chat[]>();
  for(const item of entries) {
    const day=groupDay(item.updatedAt);
    const group=groups.get(day) ?? [];
    group.push(item);groups.set(day,group);
  }
  return <div className="copilot-history">
    <div className="copilot-history-title"><strong>Conversations</strong></div>
    <Button className="copilot-primary" onClick={()=>{chat.newChat();if(drawer)close();}}><Plus size={17}/> New chat</Button>
    <Field label="Search conversations" type="search" value={chat.search} maxLength={100} onChange={event=>chat.setSearch(event.target.value)}/>
    <div className="copilot-history-list">
      {!entries.length&&<small>{chat.listBusy?'Loading conversations…':chat.search?'No matching conversations.':'No conversations for this farm yet.'}</small>}
      {Array.from(groups,([day,items])=><section key={day}><h3>{day}</h3>
        {items.map(item=><div className="copilot-history-row" data-active={chat.active?.id===item.id} key={item.id}>
          <button type="button" title={item.title} onClick={()=>{void chat.select(item);if(drawer)close();}}>{item.title}</button>
          <Button title="Rename" aria-label={'Rename '+item.title} onClick={()=>{setTitle(item.title);setEditing({chat:item,kind:'rename'});}}><Pencil size={14}/></Button>
          <Button title="Delete" aria-label={'Delete '+item.title} onClick={()=>setEditing({chat:item,kind:'delete'})}><Trash2 size={14}/></Button>
        </div>)}
      </section>)}
    </div>
    {editing&&<Modal title={editing.kind==='rename'?'Rename conversation':'Delete conversation'} open onClose={()=>setEditing(undefined)} preventClose={busy}>
      <form className="record-dialog" onSubmit={async event=>{
        event.preventDefault();setBusy(true);
        const saved=editing.kind==='rename'?await chat.rename(editing.chat,title.trim()):await chat.remove(editing.chat);
        setBusy(false);if(saved)setEditing(undefined);
      }}>
        {editing.kind==='rename'?<Field label="Conversation title" value={title} onChange={event=>setTitle(event.target.value)} required maxLength={100}/>:
          <p>Delete “{editing.chat.title}” and its message history?</p>}
        {chat.error&&<p role="alert">{chat.error}</p>}
        <div className="record-actions"><Button onClick={()=>setEditing(undefined)} disabled={busy}>Cancel</Button>
          <Button className="ws-primary" type="submit" disabled={busy || (editing.kind==='rename'&&!title.trim())}>
            {editing.kind==='rename'?'Save title':'Delete conversation'}</Button></div>
      </form>
    </Modal>}
  </div>;
}

function ChatBody({name,compact=false,farm,page}:{name?:string;compact?:boolean;farm?:string;page?:string}) {
  const chat=useChat();
  const scroll=useRef<HTMLDivElement>(null);
  const following=useRef(true);
  const [copied,setCopied]=useState('');
  useLayoutEffect(()=>{
    if(scroll.current&&following.current) scroll.current.scrollTop=scroll.current.scrollHeight;
  },[chat.messages]);
  useLayoutEffect(()=>{following.current=true;if(scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight;},[chat.active?.id]);
  const hasMessages=chat.messages.length>0;
  const prompts=compact?(pagePrompts[page ?? '']??[0,6]).map(index=>suggestions[index]):suggestions;
  function addImages(files:File[]) {
    try {chat.setImages(mergeImages(chat.images,files));chat.setError('');}
    catch(error){chat.setError(error instanceof Error?error.message:'Image selection failed.');}
  }
  return <>
    <div className="copilot-message-scroll" ref={scroll} onScroll={()=>{
      const node=scroll.current;if(node)following.current=node.scrollHeight-node.scrollTop-node.clientHeight<72;
    }}>
      {!hasMessages?<div className="copilot-welcome">
        {!compact&&<div className="copilot-emblem" aria-hidden="true"><Sprout size={28}/></div>}
        <h1>{compact?'How can I help?':name?'How can I help, '+name+'?':'How can I help with your farm?'}</h1>
        <p>{farm?farm+' · ':''}Ask about crops, farm operations or profitability.</p>
        <div className="copilot-suggestions">{prompts.map(({title,prompt,icon:Icon})=><button type="button" key={title}
          onClick={()=>{following.current=true;void chat.send(prompt);}}><Icon size={19}/><span><strong>{title}</strong><small>{prompt}</small></span></button>)}</div>
      </div>:<div className="copilot-transcript">
        {chat.messages.map(message=><article className="copilot-turn" data-role={message.role} key={message.id}>
          <strong>{message.role==='user'?'You':'AgriPak Copilot'}</strong>
          {message.role==='user'?<p dir="auto">{message.content}</p>:<div className="copilot-markdown" dir="auto">
            {message.content?<ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} disallowedElements={['img']}
              components={{table:({children})=><div className="copilot-table"><table>{children}</table></div>,
                a:({children})=><span>{children}</span>}}>{message.content}</ReactMarkdown>:
              <p role="status">Preparing your response…</p>}
          </div>}
          {message.grounding?.chart&&<Suspense fallback={null}><GroundedChart chart={message.grounding.chart}/></Suspense>}
          {!chat.generating&&message.role==='assistant'&&message.content&&
            <Button aria-label="Copy response" onClick={()=>void navigator.clipboard.writeText(message.content)
              .then(()=>setCopied(message.id)).catch(()=>chat.setError('Clipboard unavailable. Select the response to copy it.'))}>
              <Copy size={15}/><span className="sr-only">{copied===message.id?'Copied':'Copy'}</span></Button>}
        </article>)}
      </div>}
    </div>
    <div className="copilot-composer" onDragOver={event=>{if(event.dataTransfer.types.includes('Files'))event.preventDefault();}}
      onDrop={event=>dropCropImages(event,addImages,chat.generating)}>
      {chat.error&&<p role="alert">{chat.error}</p>}
      {hasMessages&&!chat.generating&&<Button className="copilot-regenerate" aria-label="Regenerate response" title="Regenerate response" onClick={()=>{following.current=true;void chat.send(undefined,true);}}>
        <RotateCcw size={15}/></Button>}
      <ImagePreviews files={chat.images} onChange={chat.setImages} disabled={chat.generating}/>
      <form onSubmit={event=>{event.preventDefault();following.current=true;void chat.send();}}>
        <ImageSelect add={addImages} disabled={chat.generating} compact/>
        <textarea aria-label="Message AgriPak Copilot" placeholder="Ask AgriPak Copilot…" dir="auto" value={chat.draft} maxLength={2200} rows={2}
          onKeyDown={event=>{
            if(event.key==='Enter'&&!event.shiftKey&&!event.nativeEvent.isComposing&&event.keyCode!==229) {
              event.preventDefault();
              if(!chat.generating&&(chat.draft.trim()||chat.images.length)){following.current=true;void chat.send();}
            }
          }}
          onChange={event=>chat.setDraft(event.target.value)}/>
        {chat.generating?<Button aria-label="Stop generating" onClick={chat.stop}><Square size={16}/></Button>:
          <Button type="submit" className="copilot-primary" aria-label="Send message" disabled={!chat.draft.trim()&&!chat.images.length}><ArrowUp size={18}/></Button>}
      </form>
      <small>{chat.images.length?'Use non-confidential crop photos only. Images are sent to Gemini for assessment.':'Reports follow your farm permissions. Leave out private information.'}</small>
    </div>
  </>;
}

export function FloatingCopilot({page,pageTitle,farm}:{page:string;pageTitle:string;farm?:string}) {
  const [open,setOpen]=useState(false);
  const dark=localStorage.getItem('agripak-copilot-theme')==='dark';
  if(page==='ai')return null;
  return <div className="copilot copilot-floating" data-dark={dark} data-page={page}>
    {!open?<Button className="copilot-launch" aria-label="Open AgriPak Copilot" onClick={()=>setOpen(true)}><Sprout size={25}/></Button>:
      <section className="copilot-float-panel" aria-label="AgriPak Copilot">
        <header className="copilot-top"><div><Brand compact/><div><strong>AgriPak Copilot</strong><small>{farm ?? 'General agriculture'} · {pageTitle}</small></div></div>
          <div className="copilot-float-actions">
            <Link to="/dashboard/ai" aria-label="Expand to Full Chat" title="Expand to Full Chat" onClick={()=>setOpen(false)}><Expand size={17}/></Link>
            <Button onClick={()=>setOpen(false)} aria-label="Minimize Copilot"><Minimize2 size={17}/></Button>
            <Button onClick={()=>setOpen(false)} aria-label="Close Copilot"><X size={18}/></Button>
          </div>
        </header>
        <ChatBody compact page={page}/>
      </section>}
  </div>;
}
