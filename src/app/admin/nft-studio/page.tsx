"use client";
import {useEffect,useRef,useState} from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
const RoyalGold=dynamic(()=>import("@/components/admin/RoyalGold"),{ssr:false});
type Project={id:string;title:string;kind:"draft"|"template"};
const workspaces=["Design","Animate","Generate","Gallery","Contracts","Rights","Export","ID's"] as const;
type Workspace=typeof workspaces[number];
const descriptions:Record<Workspace,string>={Design:"Visual editor",Animate:"Animation timeline and keyframes — planned for phase two.",Generate:"Collection generation and rarity tools — planned.",Gallery:"Saved drafts and templates from your project library.",Contracts:"Contract validation and minting — not enabled in this workspace yet.",Rights:"Credential permissions and licensing — planned; do not enter private credentials.",Export:"Existing export controls are available in Design; dedicated export workspace is planned.","ID's":"Sovereign identity credential workspace — private, non-government-issued IDs."};
const endpoint="/api/admin/nft-studio/projects";
export default function NftStudio(){
 const [state,setState]=useState<"loading"|"ready"|"denied">("loading");
 const [workspace,setWorkspace]=useState<Workspace>("Design");
 const [projects,setProjects]=useState<Project[]>([]);
 const [selected,setSelected]=useState("");
 const [title,setTitle]=useState("");
 const [kind,setKind]=useState<"draft"|"template">("draft");
 const [status,setStatus]=useState("");
 const [busy,setBusy]=useState(false);
 const frame=useRef<HTMLIFrameElement>(null);
 const [artwork,setArtwork]=useState("");
 const artworkNonce=useRef("");
 function previewContainer(){const nonce=crypto.randomUUID();artworkNonce.current=nonce;setArtwork("");setStatus("Preparing 3D artwork…");frame.current?.contentWindow?.postMessage({type:"nft-artwork-request",nonce},"*");setTimeout(()=>{if(artworkNonce.current===nonce){artworkNonce.current="";setStatus("Artwork preview timed out. Try again from Design.")}},5000)}
 useEffect(()=>{if(workspace!=="Animate"||!artwork)return;const timer=window.setInterval(()=>{if(artworkNonce.current)return;const nonce=crypto.randomUUID();artworkNonce.current=nonce;frame.current?.contentWindow?.postMessage({type:"nft-artwork-request",nonce},"*");},150);return()=>{window.clearInterval(timer);artworkNonce.current=""}},[workspace,Boolean(artwork)]);
 const pending=useRef<{nonce:string;resolve:(p:unknown)=>void}|null>(null);
 async function api(url:string,body?:unknown){
 const r=await fetch(url,{credentials:"same-origin",cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
 const d=await r.json();if(!r.ok)throw Error(d.error||"Request failed");return d;
 }
 async function refresh(){const d=await api(endpoint);setProjects(d.projects);}
 useEffect(()=>{let active=true;
 fetch("/api/admin/check",{cache:"no-store",credentials:"same-origin"}).then(async r=>{const d=await r.json();if(active)setState(r.ok&&d.isAdmin===true?"ready":"denied")}).catch(()=>{if(active)setState("denied")});
 const logout=()=>{active=false;setState("denied");setWorkspace("Design");setProjects([]);setSelected("");setTitle("");setArtwork("");artworkNonce.current="";pending.current=null};
 const message=(e:MessageEvent)=>{if(e.source!==frame.current?.contentWindow||e.origin!=="null")return;if(e.data?.type==="nft-artwork-snapshot"&&artworkNonce.current&&e.data.nonce===artworkNonce.current){artworkNonce.current="";const a=e.data.artwork;if(typeof a==="string"&&a.startsWith("data:image/png;base64,")&&a.length<16000000){setArtwork(a);setWorkspace("Animate");setStatus("Container artwork ready")}else setStatus("Artwork snapshot unavailable");return}const p=pending.current;if(p&&e.data?.type==="nft-project-snapshot"&&e.data.nonce===p.nonce){pending.current=null;p.resolve(e.data.project)}if(e.data?.type==="nft-project-result")setStatus(e.data.ok?"Project opened":"Editor rejected project")};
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
 return <main className="forge2060 flex min-w-0 flex-col gap-2 p-2 text-slate-100" style={{height:"calc(100dvh - 72px)"}}>
 {state==="loading"?<p>Checking administrator session…</p>:state==="denied"?<Link href="/admin">Administrator sign-in required.</Link>:<>
 <div className="forge-brand"><div className="forge-wordmark"><svg viewBox="0 0 64 64" width="54" height="54" aria-hidden="true"><g fill="none" strokeWidth="1.8" strokeLinejoin="round"><path stroke="#8afaff" d="M32 3 58 17 58 47 32 61 6 47 6 17Z M6 17 32 32 58 17 M32 32V61 M32 3V32"/><path stroke="#b77aff" d="M6 47 32 17 58 47 M6 17 32 47 58 17 M32 17V47"/></g></svg><div><h1>NFT STUDIO</h1><span>HOLO MINT FORGE</span></div></div><nav aria-label="Studio workspaces">{workspaces.map((name,i)=><button type="button" key={name} onClick={()=>setWorkspace(name)} aria-current={workspace===name?"page":undefined} title={descriptions[name]}><span aria-hidden="true">{["◇","✦","⚙","▧","⬡","◇","⇧","▣"][i]}</span> {name}</button>)}</nav></div>
 <section className="forge-library shrink-0 rounded-lg border border-cyan-900 px-2 py-1"><div className="flex flex-wrap items-center gap-2"><h1 className="mr-2 whitespace-nowrap text-base font-bold text-cyan-300" title="Design and export sandbox. No live minting or deployment.">Project Library</h1>
 <select aria-label="Saved project" className="min-w-0 max-w-full rounded bg-slate-900 px-2 py-1 text-sm" value={selected} onChange={e=>{setSelected(e.target.value);const p=projects.find(p=>p.id===e.target.value);if(p){setTitle(p.title);setKind(p.kind)}}}><option value="">Choose saved project</option>{projects.map(p=><option key={p.id} value={p.id}>{p.title} ({p.kind})</option>)}</select>
 <input aria-label="Project title" className="min-w-0 max-w-full rounded bg-slate-900 px-2 py-1 text-sm" value={title} maxLength={160} onChange={e=>setTitle(e.target.value)} placeholder="Project title"/>
 <select aria-label="Project type" className="min-w-0 max-w-full rounded bg-slate-900 px-2 py-1 text-sm" value={kind} onChange={e=>setKind(e.target.value==="template"?"template":"draft")}><option value="draft">Draft</option><option value="template">Template</option></select>
 {["create","open","update","rename","duplicate","delete"].map(a=><button key={a} className="rounded border border-cyan-800 px-2 py-1 text-sm disabled:opacity-40" disabled={busy||(a!=="create"&&!selected)||(["create","update","rename"].includes(a)&&!title.trim())} onClick={()=>void run(a)}>{a==="create"?"Save new":a[0].toUpperCase()+a.slice(1)}</button>)}<button type="button" className="rounded border border-cyan-400 px-3 py-1 text-sm" onClick={()=>setWorkspace("ID's")}>ID's</button></div><p role="status" className="text-xs text-slate-300 empty:hidden">{status}</p></section>
 <div className="flex gap-2"><button type="button" className="rounded border border-amber-400 px-3 py-1 text-amber-200" onClick={previewContainer}>Preview container in 3D</button></div>
 <iframe ref={frame} title="Holo Mint Forge" src="/api/admin/nft-studio/editor" sandbox="allow-scripts allow-downloads" referrerPolicy="no-referrer" className="min-h-0 w-full flex-1 rounded-lg border border-cyan-900" style={{display:workspace==="Design"?"block":"none"}}/>
 {workspace==="Animate"&&artwork?<RoyalGold artwork={artwork}/>:workspace!=="Design"&&<section className="forge-workspace min-h-0 flex-1 overflow-auto rounded-xl border border-cyan-800 p-5"><h2 className="text-xl font-semibold text-cyan-200">{workspace}</h2><p className="my-3 text-sm text-slate-300">{descriptions[workspace]}</p><p className="text-sm">Project: {title||"Untitled project"} · {kind}</p><p className="my-2 text-xs text-cyan-200">Design session remains open. Save changes using Project Library.</p>{workspace==="ID's"&&<div className="mt-4 rounded-xl border border-cyan-700 bg-slate-950 p-5"><h3 className="text-lg font-semibold text-cyan-200">Sovereign Digital Identification</h3><p className="mt-2 text-sm">Private credential doorway · Non-government-issued</p><p className="mt-3 text-sm text-slate-300">Planned issuance: verify member wallet, obtain holder consent, issue non-transferable Soulbound token, and manage credential access off-chain.</p><p className="mt-3 text-amber-200 text-sm">Issuance is not enabled. Do not enter identity documents, signatures or private credential URLs here.</p></div>}{workspace==="Gallery"&&<div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{projects.length===0?<p>No saved projects.</p>:projects.map(p=><button key={p.id} type="button" className="rounded-lg border border-cyan-700 bg-slate-900 p-4 text-left" onClick={()=>{setSelected(p.id);setTitle(p.title);setKind(p.kind);setStatus("Project selected. Choose Open to replace the current design.")}}><strong>{p.title}</strong><p className="text-xs">{p.kind}</p></button>)}</div>}<button type="button" className="mt-5 rounded-lg border border-cyan-500 px-4 py-2" onClick={()=>setWorkspace("Design")}>Return to Design</button></section>}</>}<style jsx global>{`
.forge-workspace{background:radial-gradient(ellipse at 50% 100%,#10354a,transparent 70%),#061321}.forge-brand nav button:hover{box-shadow:0 0 10px #00dfff88}
.forge2060{background:#020a17;color:#eafaff}
.forge-brand{display:flex;align-items:center;flex-wrap:wrap;gap:12px;padding:8px 18px;flex-shrink:0;border-bottom:2px solid #66eaff;background:radial-gradient(ellipse at 96% 140%,#64baff88,transparent 22%),linear-gradient(115deg,#17143c,#03101e 28%,#071a2c 75%,#16264c);box-shadow:0 3px 12px #00dfff55,0 5px 14px #a34dff33}
.forge-wordmark{display:flex;align-items:center;gap:12px;min-width:245px}.forge-wordmark svg{filter:drop-shadow(0 0 7px #38eaff) drop-shadow(0 0 9px #b45cff)}.forge-wordmark h1{font-size:25px;line-height:1.1;font-weight:750;letter-spacing:.075em;text-shadow:0 0 9px #72eaff88}.forge-wordmark span{font-size:12px;letter-spacing:.22em;color:#8ee9ff}
.forge-brand nav{display:flex;flex:1;gap:8px;flex-wrap:wrap;justify-content:center}.forge-brand nav button{flex:1 1 95px;min-height:38px;transform:skewX(-14deg);border:1px solid #4085aa;border-radius:10px;background:linear-gradient(180deg,#12344d,#041424 65%,#102e43);color:#d9f4ff;font-size:13px;box-shadow:inset 0 0 7px #00cfff33}.forge-brand nav button span{color:#55f3ff;font-size:17px}.forge-brand nav button[aria-current]{border-color:#baffff;box-shadow:inset 0 0 15px #00eaff99,0 0 12px #00eaff; background:linear-gradient(180deg,#116079,#062333)}.forge-brand nav button:disabled{cursor:not-allowed;opacity:.78}
.forge-library{padding:9px 14px!important;border:1px solid #63cce8!important;border-radius:13px!important;background:linear-gradient(110deg,#0b3045,#061a2b 60%,#142a48);box-shadow:inset 0 0 10px #00dfff22,0 0 8px #00dfff44}.forge-library h1{color:#eafaff!important}.forge-library input,.forge-library select{border:1px solid #3e7996;background:#041322!important}.forge-library button{border:1px solid #529cc1;background:linear-gradient(#20536e,#092236);box-shadow:inset 0 1px #a4eaff55}.forge-library button:hover:not(:disabled){box-shadow:0 0 9px #00eaff88}.forge-library button:first-of-type{background:linear-gradient(#087c91,#064354);border-color:#3feaff}
`}</style></main>
}
