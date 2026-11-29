"use client";
import {useEffect,useRef,useState} from "react";
import Link from "next/link";
type Project={id:string;title:string;kind:"draft"|"template"};
const endpoint="/api/admin/nft-studio/projects";
export default function NftStudio(){
 const [state,setState]=useState<"loading"|"ready"|"denied">("loading");
 const [projects,setProjects]=useState<Project[]>([]);
 const [selected,setSelected]=useState("");
 const [title,setTitle]=useState("");
 const [kind,setKind]=useState<"draft"|"template">("draft");
 const [status,setStatus]=useState("");
 const [busy,setBusy]=useState(false);
 const frame=useRef<HTMLIFrameElement>(null);
 const pending=useRef<{nonce:string;resolve:(p:unknown)=>void}|null>(null);
 async function api(url:string,body?:unknown){
 const r=await fetch(url,{credentials:"same-origin",cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
 const d=await r.json();if(!r.ok)throw Error(d.error||"Request failed");return d;
 }
 async function refresh(){const d=await api(endpoint);setProjects(d.projects);}
 useEffect(()=>{let active=true;
 fetch("/api/admin/check",{cache:"no-store",credentials:"same-origin"}).then(async r=>{const d=await r.json();if(active)setState(r.ok&&d.isAdmin===true?"ready":"denied")}).catch(()=>{if(active)setState("denied")});
 const logout=()=>{active=false;setState("denied");setProjects([]);setSelected("");setTitle("");pending.current=null};
 const message=(e:MessageEvent)=>{if(e.source!==frame.current?.contentWindow||e.origin!=="null")return;const p=pending.current;if(p&&e.data?.type==="nft-project-snapshot"&&e.data.nonce===p.nonce){pending.current=null;p.resolve(e.data.project)}if(e.data?.type==="nft-project-result")setStatus(e.data.ok?"Project opened":"Editor rejected project")};
 window.addEventListener("admin-logout",logout);window.addEventListener("message",message);
 return()=>{active=false;window.removeEventListener("admin-logout",logout);window.removeEventListener("message",message)};
 },[]);
 useEffect(()=>{if(state==="ready")refresh().catch(e=>setStatus(e.message))},[state]);
 async function run(action:string){if(busy)return;if(action==="delete"&&!window.confirm("Delete this saved project?"))return;setBusy(true);setStatus("");
 try{
 if(action==="open"){const d=await api(endpoint+"?id="+encodeURIComponent(selected));frame.current?.contentWindow?.postMessage({type:"nft-project-open",project:d.project},"*");setTitle(d.title);setKind(d.kind);setStatus("Opening project…");return}
 let project:unknown;
 if(action==="create"||action==="update"){project=await new Promise((resolve,reject)=>{const nonce=crypto.randomUUID();pending.current={nonce,resolve};frame.current?.contentWindow?.postMessage({type:"nft-project-request",nonce},"*");setTimeout(()=>{if(pending.current?.nonce===nonce){pending.current=null;reject(Error("Editor did not respond"))}},5000)});}
 const d=await api(endpoint,{action,id:selected,title,kind,project});setSelected(action==="delete"?"":d.id);await refresh();setStatus("Project library updated");
 }catch(e){setStatus(e instanceof Error?e.message:"Request failed")}finally{setBusy(false)}}
 return <main className="flex min-w-0 flex-col gap-2 p-2 text-slate-100" style={{height:"calc(100dvh - 72px)"}}>
 {state==="loading"?<p>Checking administrator session…</p>:state==="denied"?<Link href="/admin">Administrator sign-in required.</Link>:<>
 <section className="shrink-0 rounded-lg border border-cyan-900 px-2 py-1"><div className="flex flex-wrap items-center gap-2"><h1 className="mr-2 whitespace-nowrap text-base font-bold text-cyan-300" title="Design and export sandbox. No live minting or deployment.">NFT Studio</h1>
 <select aria-label="Saved project" className="min-w-0 max-w-full rounded bg-slate-900 px-2 py-1 text-sm" value={selected} onChange={e=>{setSelected(e.target.value);const p=projects.find(p=>p.id===e.target.value);if(p){setTitle(p.title);setKind(p.kind)}}}><option value="">Choose saved project</option>{projects.map(p=><option key={p.id} value={p.id}>{p.title} ({p.kind})</option>)}</select>
 <input aria-label="Project title" className="min-w-0 max-w-full rounded bg-slate-900 px-2 py-1 text-sm" value={title} maxLength={160} onChange={e=>setTitle(e.target.value)} placeholder="Project title"/>
 <select aria-label="Project type" className="min-w-0 max-w-full rounded bg-slate-900 px-2 py-1 text-sm" value={kind} onChange={e=>setKind(e.target.value==="template"?"template":"draft")}><option value="draft">Draft</option><option value="template">Template</option></select>
 {["create","open","update","rename","duplicate","delete"].map(a=><button key={a} className="rounded border border-cyan-800 px-2 py-1 text-sm disabled:opacity-40" disabled={busy||(a!=="create"&&!selected)||(["create","update","rename"].includes(a)&&!title.trim())} onClick={()=>void run(a)}>{a==="create"?"Save new":a[0].toUpperCase()+a.slice(1)}</button>)}</div><p role="status" className="text-xs text-slate-300 empty:hidden">{status}</p></section>
 <iframe ref={frame} title="Holo Mint Forge" src="/api/admin/nft-studio/editor" sandbox="allow-scripts allow-downloads" referrerPolicy="no-referrer" className="min-h-0 w-full flex-1 rounded-lg border border-cyan-900"/></>}</main>
}
