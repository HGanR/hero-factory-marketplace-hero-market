"use client";
import { useEffect, useRef, useState } from "react";
type Project = { id:string; title:string; kind:"draft"|"template" };
const endpoint="/api/member/nft-studio/projects";
async function api(id?:string, body?:object) {
 const r=await fetch(endpoint+(id?"?id="+encodeURIComponent(id):""),{cache:"no-store",credentials:"same-origin",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
 const d=await r.json(); if(!r.ok) throw Error(d.error||"Request failed"); return d;
}
export default function MemberProjectEditor(){
 const frame=useRef<HTMLIFrameElement>(null);
 const pending=useRef<{nonce:string;resolve:(v:unknown)=>void}|null>(null);
 const [projects,setProjects]=useState<Project[]>([]);
 const [selected,setSelected]=useState("");
 const [opened,setOpened]=useState("");
 const [title,setTitle]=useState("");
 const [kind,setKind]=useState<Project["kind"]>("draft");
 const [status,setStatus]=useState("");
 const [busy,setBusy]=useState(false);
 const [revision,setRevision]=useState(0);
 async function refresh(){const d=await api();setProjects(d.projects);}
 useEffect(()=>{
  let alive=true;
  api().then(d=>{if(alive)setProjects(d.projects)}).catch(e=>{if(alive)setStatus(e.message)});
  const listener=(e:MessageEvent)=>{
   if(e.source!==frame.current?.contentWindow||e.origin!=="null")return;
   const p=pending.current;
   if(p&&e.data?.type==="nft-project-snapshot"&&e.data.nonce===p.nonce){pending.current=null;p.resolve(e.data.project);}
   if(e.data?.type==="nft-project-result")setStatus(e.data.ok?"Project opened":"Editor rejected project");
  };
  window.addEventListener("message",listener);
  return()=>{alive=false;window.removeEventListener("message",listener);pending.current=null;};
 },[]);
 async function run(action:string){
  if(busy)return;
  if(action==="delete"&&!window.confirm("Delete this saved project?"))return;
  if((action==="new"||action==="open")&&!window.confirm("Replace the current design? Unsaved changes will be lost."))return;
  setBusy(true);setStatus("");
  try{
   if(action==="new"){setSelected("");setOpened("");setTitle("");setKind("draft");setRevision(v=>v+1);return;}
   if(action==="open"){const d=await api(selected);frame.current?.contentWindow?.postMessage({type:"nft-project-open",project:d.project},"*");setTitle(d.title);setKind(d.kind);setOpened(selected);setStatus("Opening project…");return;}
   let project:unknown;
   if(action==="create"||action==="update"){
    project=await new Promise((resolve,reject)=>{const nonce=crypto.randomUUID();pending.current={nonce,resolve};frame.current?.contentWindow?.postMessage({type:"nft-project-request",nonce},"*");setTimeout(()=>{if(pending.current?.nonce===nonce){pending.current=null;reject(Error("Editor did not respond"));}},5000);});
   }
   const id=action==="update"?opened:selected;
   const d=await api(undefined,{action,id,title,kind,project});
   if(action==="create"){setOpened(d.id);setSelected(d.id);}
   if(action==="delete"){if(opened===selected)setOpened("");setSelected("");}
   await refresh();setStatus("Project "+(action==="delete"?"deleted":"saved"));
  }catch(e){setStatus(e instanceof Error?e.message:"Request failed");}finally{setBusy(false);}
 }
 return <section className="space-y-3">
 <div className="rounded-xl border border-cyan-500/40 bg-slate-900 p-4 space-y-3">
 <h2 className="text-lg font-semibold text-cyan-200">Private Project Library</h2>
 <div className="flex flex-wrap gap-2">
 <select aria-label="Saved projects" className="bg-slate-950 border rounded p-2" value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Select saved project</option>{projects.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select>
 <input aria-label="Project title" className="bg-slate-950 border rounded p-2" maxLength={160} value={title} onChange={e=>setTitle(e.target.value)} placeholder="Project title"/>
 <select aria-label="Project type" className="bg-slate-950 border rounded p-2" value={kind} onChange={e=>setKind(e.target.value as Project["kind"])}><option value="draft">Draft</option><option value="template">Template</option></select>
 </div>
 <div className="flex flex-wrap gap-2">{[["new","New Project",false],["create","Save As",!title.trim()],["update","Save",!opened||!title.trim()],["open","Open",!selected],["rename","Rename",!selected||!title.trim()],["duplicate","Duplicate",!selected],["delete","Delete",!selected]].map(([action,label,disabled])=><button key={String(action)} type="button" disabled={busy||Boolean(disabled)} onClick={()=>void run(String(action))} className="rounded border border-cyan-600 px-3 py-2 disabled:opacity-40 hover:bg-cyan-950">{label}</button>)}</div>
 <p role="status" className="text-sm text-cyan-200">{status}</p>
 </div>
 <iframe key={revision} ref={frame} title="NFT Studio" src="/api/member/nft-studio/editor" sandbox="allow-scripts allow-downloads" referrerPolicy="no-referrer" className="h-[80vh] min-h-[480px] w-full rounded-xl border border-cyan-500/40 bg-slate-900"/>
 </section>;
}
