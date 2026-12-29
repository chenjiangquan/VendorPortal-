"use client";
import { Replies } from "./Replies";
import { Fragment, useEffect, useRef, useState } from "react";
import { ArrowLeft, Factory, Inbox as InboxIcon, MailPlus, Tag, MessageSquare, Search, Send, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";

type Peer = {id:string; name:string; support?:boolean};
type Thread = Peer & {preview:string; unread:number; sender:string; reminder?:boolean;tags?:string[]};
type Card = {title:string; image:string|null; url:string};
type Msg = {id:number; sender:string; body:string; product:Card|null; created_at:string};
type Attachment = {handle:string; card:Card};
type Side = "vendor"|"buyer"|"admin";
async function api<T>(side:Side, task:string, args:Record<string,string|number|string[]>={}, post=false):Promise<T> {
  const params = {task,...args};
  const url = "/api/messages/"+side+(post ? "" : "?"+new URLSearchParams(Object.entries(params).map(([k,v])=>[k,String(v)])));
  const res = await fetch(url,post ? {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(params)} : {cache:"no-store"});
  const result = await res.json();
  if (!res.ok) throw new Error(result.error || "Could not load messages.");
  return result;
}
function ProductCard({card}:{card:Card}) {
  return <a className="flex items-center gap-3 rounded border border-line bg-white p-2 text-sm font-semibold text-ink" href={card.url} target="_blank" rel="noopener noreferrer">
    {card.image && <img alt="" src={card.image} className="h-12 w-12 shrink-0 rounded object-cover" />}<span>{card.title}</span></a>;
}
export function BuyerAccess({product,contact,expired,single,replyNotice}:{product?:string;contact?:string;expired:boolean;single?:boolean;replyNotice?:string}) {
  const [mounted,setMounted]=useState(false), [busy,setBusy]=useState(false), [notice,setNotice]=useState("");
  useEffect(()=>setMounted(true),[]);
  return <form className={single?"w-full space-y-4 p-5 sm:p-6":"mx-auto my-12 max-w-sm space-y-4 rounded-lg border border-line bg-white p-6"} onSubmit={async e=>{
    e.preventDefault(); const email=String(new FormData(e.currentTarget).get("email")||"").trim();setBusy(true);
    try {const r=await fetch("/api/messages/buyer/access",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,product,contact,single})});
      setNotice(r.ok?"Check your email. Open the sign-in link in this browser.":(await r.json()).error);
    } catch {setNotice("Connection failed. Please try again.");} finally {setBusy(false);}
  }}>
    {single?<p className="text-sm text-ink">Enter your email to message this brand. No password needed.</p>:<h2 className="text-lg font-semibold">Sign in to your inbox</h2>}
    {expired && <p role="alert">That link has expired. Request a new one.</p>}
    <label className="block text-sm">Email address<input type="email" name="email" autoComplete="email" required className="mt-2 w-full rounded border border-line p-2"/></label>
    <button className="rounded bg-ink px-4 py-2 text-white disabled:opacity-50" disabled={busy||!mounted}>Email me a sign-in link</button>
    {replyNotice&&<p className="text-sm text-slate-600">{replyNotice}</p>}
    <p className="text-sm" role="status">{notice}</p>
  </form>;
}
export function Inbox({side,product,contact,single=false}:{side:Side;product?:string;contact?:string;single?:boolean}) {
  const { t: tr,language } = useI18n();
  const zh=language==="zh";
  const [threads,setThreads]=useState<Thread[]>([]), [peer,select]=useState<Peer|null>(null);
  const [directory,setDirectory]=useState(false),[q,query]=useState(""),[matches,setMatches]=useState<Peer[]>([]);
  const [attachment,attach]=useState<Attachment|null>(null),[revision,refresh]=useState(0);
  const [error,err]=useState(""),[ready,setReady]=useState(false);
  const [onlyUnread,filterUnread]=useState(false),[tag,filterTag]=useState("");
  const [saving,setSaving]=useState(false);
  const tags=[...new Set(threads.flatMap(v=>v.tags??[]))];
  const filtered=threads.filter(v=>(!onlyUnread||v.unread>0)&&(!tag||v.tags?.includes(tag)));
  const current=threads.find(v=>v.id===peer?.id);
  async function organize(id:string,task:"remind"|"dismiss"|"tags",values?:string[]){
    setSaving(true);
    try{
      await api(side,task,{peer:id,...(values&&{tags:values})},true);
      if(task==="remind"&&contact===id)window.history.replaceState(window.history.state,"",location.pathname);
      if(task==="remind")select(p=>p?.id===id?null:p);
      if(task==="tags"&&tag&&!values?.includes(tag))filterTag("");
      refresh(n=>n+1);
      window.dispatchEvent(new Event("inbox-read"));
    }catch(e){err((e as Error).message);}
    finally{setSaving(false);}
  }
  const pendingContact=useRef(contact);
  useEffect(()=>{
    if(single)return;
    let live=true;
    const load=()=>api<Thread[]>(side,"threads").then(v=>{if(live){setThreads(v);setReady(true);
      if(side!=="buyer"&&pendingContact.current){const found=v.find(t=>t.id===pendingContact.current);
        pendingContact.current=undefined;if(found){select(found);if(found.reminder)void organize(found.id,"dismiss");}else err("Conversation unavailable.");}
    }}).catch(e=>live&&err(e.message));
    void load(); const id=window.setInterval(load,15000);return()=>{live=false;clearInterval(id);};
  },[side,revision,single]);
  useEffect(()=>{
    if(!product)return;let live=true;
    api<Peer & {product:Card}>(side,"resolve",{product}).then(v=>{if(live){select(v);attach({handle:product,card:v.product});}})
      .catch(e=>live&&err(e.message));return()=>{live=false;};
  },[product,side]);
  useEffect(()=>{
    if(side!=="buyer"||!contact||product)return;
    let live=true;api<Peer>(side,"contact",{peer:contact}).then(v=>live&&select(v)).catch(e=>live&&err(e.message));
    return()=>{live=false;};
  },[side,contact,product]);
  useEffect(()=>{
    if(!directory)return;let live=true;setMatches([]);
    const id=setTimeout(()=>api<Peer[]>(side,"directory",{q}).then(v=>live&&setMatches(v)).catch(e=>live&&err(e.message)),180);
    return()=>{live=false;clearTimeout(id);};
  },[side,directory,q]);
  function open(p:Peer|null){if(p&&threads.find(v=>v.id===p.id)?.reminder)void organize(p.id,"dismiss");select(p);attach(null);setDirectory(false);err("");}
  if(single){
    if(error)return <p role="alert" className="p-4 text-red-800">{error}</p>;
    if(!peer)return <p role="status" className="p-4 text-sm text-slate-600">Opening conversation…</p>;
    return <Conversation key={peer.id} {...{side,peer,attachment,tr}} onRemove={()=>attach(null)}/>;
  }
  return <section className={side!=="buyer" ? "flex h-full min-h-0 flex-col" : "mx-auto max-w-6xl"}>
    {error && <p role="alert" className="mb-2 bg-red-50 p-3 text-red-800">{error}</p>}
    <div className={side!=="buyer" ? "grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] overflow-hidden bg-white md:grid-cols-[clamp(220px,28%,380px)_minmax(0,1fr)]" : "grid min-h-[520px] overflow-hidden rounded-lg border border-line bg-white md:grid-cols-[minmax(215px,32%)_1fr]"}>
      <aside className={(peer&&!directory?"hidden md:block ":"")+"min-w-0 border-r border-line "+(side!=="buyer"?"min-h-0 overflow-y-auto":"")}>
        <header className="sticky top-0 flex min-h-16 items-center justify-between gap-2 border-b border-line bg-white p-4"><strong>{directory?"Find a supplier":tr("inbox.conversations")}</strong>
          {side==="vendor"&&<Replies/>}
          {side==="buyer"&&<button disabled={!ready} aria-label={directory?"Back to conversations":"New message"} title={directory?"Back to conversations":"New message"} className="rounded p-2 hover:bg-panel disabled:opacity-40" onClick={()=>setDirectory(!directory)}>{directory?<X size={20}/>:<MailPlus size={20}/>}</button>}</header>
        {side==="vendor"&&<div className="flex flex-wrap items-center gap-2 border-b border-line p-3 text-sm">
          <button aria-pressed={onlyUnread} onClick={()=>filterUnread(!onlyUnread)} className="rounded-lg border border-line px-3 py-1.5 aria-pressed:bg-neutral-200">{zh?"只看未读":"Unread only"}</button>
          <select aria-label={zh?"筛选标签":"Filter tags"} className="min-w-0 flex-1 rounded-lg border border-line bg-white px-2 py-1.5" value={tag} onChange={e=>filterTag(e.target.value)}>
            <option value="">{zh?"全部标签":"All tags"}</option>
            {tags.map(t=><option key={t}>{t}</option>)}
          </select>
        </div>}
        {directory?<><label className="m-3 flex items-center gap-2 rounded border border-line px-2"><Search size={16}/><input autoFocus aria-label="Search suppliers" placeholder="Search suppliers" value={q} onChange={e=>query(e.target.value)} className="min-w-0 w-full py-2"/></label>
          {matches.map(v=><button className="flex w-full items-center gap-2 border-b border-line p-4 text-left text-sm hover:bg-panel" key={v.id} onClick={()=>open(v)}><Factory size={17}/>{v.name}</button>)}
          {!matches.length&&<p className="p-4 text-sm text-slate-500">No suppliers found.</p>}</>:
          <>{filtered.map(v=><button className={"block w-full border-b border-line p-4 text-left "+(v.id===peer?.id?"bg-panel":"hover:bg-panel")} key={v.id} onClick={()=>open(v)}>
            <div className="flex justify-between gap-2 text-sm font-semibold"><span>{v.name}</span>{v.unread>0&&<span className="rounded bg-[#b91c1c] px-2 text-white">{v.unread}</span>}</div>
            <p className="mt-1 truncate text-sm text-slate-500">{v.preview}</p>
            {v.tags?.map(t=><span key={t} className="mr-1 inline-block max-w-full break-all rounded bg-emerald-50 px-2 text-xs text-emerald-900">{t}</span>)}
            {v.support&&<small className="mr-2 font-medium text-emerald-800">{tr("chat.vendor")}</small>}
            {side!=="buyer"&&(v.sender!==side||(side==="vendor"&&v.preview.startsWith("[Auto-reply] ")))&&<small className="text-amber-800">{tr("inbox.awaiting")}</small>}
          </button>)}
          {ready&&!filtered.length&&<p className="p-4 text-sm text-slate-500">{tr("inbox.empty")}</p>}</>}
      </aside>
      {peer&&!directory?<Conversation key={peer.id} {...{side,peer,attachment,tr}} onRemove={()=>attach(null)} onBack={()=>open(null)} tools={side==="vendor"&&current?{zh,disabled:saving,tags:current.tags??[],save:values=>organize(current.id,"tags",values),remind:()=>organize(current.id,"remind")}:undefined} onChange={()=>refresh(v=>v+1)}/>:
        <div className="hidden flex-col items-center justify-center gap-3 text-slate-500 md:flex"><InboxIcon size={28}/>{tr("inbox.select")}</div>}
    </div>
    {side==="buyer"&&<button className="mt-3 text-sm underline" onClick={async()=>{try{await api(side,"logout",{},true);location.reload();}catch(e){err((e as Error).message);}}}>Sign out of inbox</button>}
  </section>;
}
export function VendorChat() {
  const {t}=useI18n();
  return <Conversation side="vendor" peer={{id:"",name:t("chat.title"),support:true}} attachment={null} onRemove={()=>{}} tr={t}/>;
}

function CustomerTools({zh,disabled,tags,save,remind}:{zh:boolean;disabled:boolean;tags:string[];save:(tags:string[])=>void;remind:()=>void}){
  const [editing,edit]=useState(false),[text,setText]=useState("");
  const label=zh?"客户标签":"Customer tags", unread=zh?"标为未读":"Mark unread";
  return <fieldset disabled={disabled} className="ml-auto flex min-w-0 flex-wrap items-center gap-2 text-sm">
    <button title={unread} aria-label={unread} className="flex items-center gap-1 rounded-lg border border-line p-2" onClick={remind}>
      <MailPlus size={16}/><span className="hidden lg:inline">{unread}</span>
    </button>
    <button aria-expanded={editing} title={label} aria-label={label} className="flex items-center gap-1 rounded-lg border border-line p-2" onClick={()=>edit(!editing)}>
      <Tag size={16}/><span className="hidden lg:inline">{label} ({tags.length})</span>
    </button>
    {editing&&<form className="flex w-full flex-wrap items-center gap-2" onSubmit={e=>{
      e.preventDefault();const value=text.trim();
      if(value&&!tags.includes(value)&&tags.length<10){save([...tags,value]);setText("");}
    }}>
      {tags.map(t=><button type="button" key={t} className="inline-flex max-w-full items-center gap-1 break-all rounded-md bg-emerald-50 px-2 py-1 text-emerald-900" aria-label={(zh?"移除 ":"Remove ")+t} onClick={()=>save(tags.filter(x=>x!==t))}>{t}<X size={14}/></button>)}
      {tags.length<10&&<><input autoFocus aria-label={label} className="min-w-0 flex-1 rounded-lg border border-line px-2 py-1" maxLength={24} placeholder={zh?"例如：待跟进":"e.g. Follow up"} value={text} onChange={e=>setText(e.target.value)}/>
      <button disabled={!text.trim()||tags.includes(text.trim())} className="rounded-md bg-ink px-3 py-1 text-white disabled:opacity-50">{zh?"添加":"Add"}</button></>}
    </form>}
  </fieldset>;
}

function Conversation({side,peer,attachment,onRemove,onBack,onChange,tr,tools}:{tools?:React.ComponentProps<typeof CustomerTools>;side:Side;peer:Peer;attachment:Attachment|null;onRemove:()=>void;onBack?:()=>void;onChange?:()=>void;tr:ReturnType<typeof useI18n>["t"]}) {
  const widget=side==="vendor"&&peer.support;
  const target:Record<string,string>=widget?{chat:"1"}:peer.support?{chat:"1",peer:peer.id}:{peer:peer.id};
  const inputId=widget?"vendor-chat-body":"message-body";
  const [messages,setMessages]=useState<Msg[]>([]),[draft,setDraft]=useState(""),[busy,setBusy]=useState(false);
  const [error,err]=useState(""),[more,setMore]=useState(false),[rev,bump]=useState(0);
  // Display one automatic notice in today's chat, without advancing either read cursor.
  const today = new Date().toDateString();
  const firstToday = widget && messages.find(m=>m.sender==="vendor" && new Date(m.created_at).toDateString()===today);
  const read=useRef(0), older=useRef(false),end=useRef<HTMLDivElement>(null),last=useRef(0);
  const change=useRef(onChange);change.current=onChange;
  useEffect(()=>{
    let live=true;
    async function load(){
      try{
        const rows=await api<Msg[]>(side,"history",target); if(!live)return;
        setMessages(prev=>[...new Map([...prev,...rows].map(m=>[m.id,m])).values()].sort((a,b)=>a.id-b.id));
        if(!older.current)setMore(rows.length===50);
        const latest=rows.at(-1)?.id;
        if(latest&&latest!==last.current){last.current=latest;requestAnimationFrame(()=>end.current?.scrollIntoView({block:"nearest"}));}
        if(latest&&latest>read.current&&document.visibilityState==="visible"){
          await api(side,"read",{...target,cursor:latest},true);if(live){read.current=latest;change.current?.();window.dispatchEvent(new Event("inbox-read"));}
        }
      }catch(e){if(live)err((e as Error).message);}
    }
    const update=()=>{if(!document.hidden)void load();};
    void load();const id=setInterval(update,peer.support?4000:8000);
    document.addEventListener("visibilitychange",update);
    return()=>{live=false;clearInterval(id);document.removeEventListener("visibilitychange",update);};
  },[side,peer.id,peer.support,rev]);
  async function previous(){try{const rows=await api<Msg[]>(side,"history",{...target,cursor:messages[0].id});older.current=true;
    setMessages(prev=>[...new Map([...rows,...prev].map(m=>[m.id,m])).values()]);setMore(rows.length===50);}catch(e){err((e as Error).message);}}
  return <article className="flex min-h-0 min-w-0 flex-1 flex-col">
    {!widget&&<header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-4 py-3 min-h-16">{onBack&&<button className="md:hidden" title={tr("common.back")} aria-label={tr("common.back")} onClick={onBack}><ArrowLeft size={20}/></button>}
      <MessageSquare size={18}/><h2 className="min-w-0 break-words font-semibold">{peer.name}</h2>
      {tools&&<CustomerTools {...tools} disabled={tools.disabled||busy} remind={()=>{
        if(!draft.trim()||confirm(tools.zh?"放弃未发送的内容并标为未读？":"Discard draft and mark unread?"))tools.remind();
      }}/>}
      {peer.support&&<span className="text-xs text-emerald-800">{tr("chat.vendor")}</span>}</header>}
    <div className={widget ? "min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[#f9faf7] p-4" : side!=="buyer"||!onBack ? "min-h-0 flex-1 overflow-y-auto overscroll-contain p-4" : "h-[45vh] max-h-[55vh] min-h-56 flex-1 basis-auto overflow-y-auto p-4"}>
      {widget&&!more&&<div className="mb-4 mt-3 max-w-[90%] rounded-lg bg-[#e5eedf] p-3 text-sm leading-relaxed text-[#183c30]">{tr("chat.greeting")}</div>}
      {more&&<button onClick={previous} className="text-sm underline">{tr("inbox.earlier")}</button>}
      {messages.map(m=><Fragment key={m.id}><div className={"my-3 flex flex-col "+(m.sender===side?"items-end":"items-start")}>
        <div className={"max-w-[90%] space-y-2 break-words rounded-lg p-3 "+(widget?(m.sender===side?"bg-[#124537] text-white":"bg-[#e5eedf]"):m.sender===side?"bg-emerald-50":"bg-panel")}>{m.product&&<ProductCard card={m.product}/>}
        <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p></div>
        <time className="mt-1 text-xs text-slate-500" dateTime={m.created_at}>{new Date(m.created_at).toLocaleString()}</time>
      </div>
        {firstToday && firstToday.id===m.id && <div className="my-3 max-w-[90%] rounded-lg bg-[#e5eedf] p-3 text-sm leading-relaxed text-[#183c30]">
          <strong className="mb-1 block text-xs">{tr("chat.automatic")}</strong>{tr("chat.busy")}
        </div>}
      </Fragment>)}<div ref={end}/></div>
    {side==="vendor"&&!widget&&<div className="border-t border-line px-4 pt-2"><Replies insert={text=>{
      const next=draft?draft+"\n"+text:text;
      if(next.length>4000||busy)return false;
      setDraft(next);
      requestAnimationFrame(()=>document.getElementById(inputId)?.focus());
      return true;
    }}/></div>}
    <form className={side==="vendor"&&!widget?"space-y-2 px-4 pb-4 pt-2":"space-y-2 border-t border-line p-4"} onSubmit={async e=>{e.preventDefault();if(!draft.trim()||busy)return;setBusy(true);err("");
      try{await api(side,"send",{...target,body:draft.trim(),...(attachment?{product:attachment.handle}:{})},true);
        setDraft("");onRemove();onChange?.();bump(v=>v+1);
      }catch(e){err((e as Error).message);}finally{setBusy(false);}
    }}>
      {attachment&&<div className="flex items-center gap-2"><ProductCard card={attachment.card}/><button aria-label="Remove product" type="button" onClick={onRemove}><X size={16}/></button></div>}
      {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
      {side==="buyer"&&!messages.length&&<p className="text-xs text-slate-600">When you send an enquiry, we save your verified email in our customer records. This does not subscribe you to marketing.</p>}
      <label className="sr-only" htmlFor={inputId}>{tr("inbox.message")}</label>
      <div className={widget?"flex items-center gap-2":"space-y-2"}>
      <textarea id={inputId} rows={2} maxLength={4000} readOnly={busy} value={draft} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{
        if(e.key!=="Enter"||e.shiftKey||e.altKey||e.ctrlKey||e.metaKey||e.nativeEvent.isComposing||e.nativeEvent.keyCode===229)return;
        e.preventDefault();
        if(!e.repeat&&!busy&&draft.trim())e.currentTarget.form?.requestSubmit();
      }} placeholder={tr("inbox.write")} className="w-full rounded border border-line p-2 text-sm"/>
      <div className="flex justify-end"><button disabled={busy||!draft.trim()} aria-label={tr("inbox.send")} title={tr("inbox.send")} className={"flex items-center gap-2 text-sm text-white disabled:opacity-40 "+(widget?"rounded-full bg-[#124537] p-3":"rounded bg-ink px-4 py-2")}><Send size={widget?18:15}/>{!widget&&tr("inbox.send")}</button></div>
      </div>
    </form>
  </article>;
}
