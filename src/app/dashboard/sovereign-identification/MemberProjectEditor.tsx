"use client";
import {useEffect,useRef,useState} from "react";
const endpoint="/api/member/sovereign-identification/projects";
type Entry={id:string;updated_at:string};
async function api(id?:string,body?:object){
 const r=await fetch(endpoint+(id?"?id="+encodeURIComponent(id):""),{cache:"no-store",credentials:"same-origin",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
 const d=await r.json();if(!r.ok)throw Error(d.error||"Request failed");return d;
}
export default function MemberProjectEditor(){
 const frame=useRef<HTMLIFrameElement>(null);
 const pending=useRef<{id:string;resolve:(v:unknown)=>void;reject:(e:Error)=>void;timer:ReturnType<typeof setTimeout>}|null>(null);
 const lock=useRef(false);
 const [entries,setEntries]=useState<Entry[]>([]),[selected,setSelected]=useState(""),[opened,setOpened]=useState(""),[title,setTitle]=useState(""),[status,setStatus]=useState(""),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
 async function refresh(){setEntries((await api()).projects);}
 useEffect(()=>{
 let active=true;api().then(d=>{if(active)setEntries(d.projects)}).catch(e=>{if(active)setStatus(e.message)});
 const listener=(e:MessageEvent)=>{const p=pending.current;if(!p||e.source!==frame.current?.contentWindow||e.origin!=="null"||e.data?.channel!=="sovereign-draft-v1"||e.data.id!==p.id)return;clearTimeout(p.timer);pending.current=null;if(e.data.ok===true)p.resolve(e.data.snapshot);else p.reject(Error("Editor rejected draft"));};
 const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue="";};
 window.addEventListener("message",listener);window.addEventListener("beforeunload",warn);
 return()=>{active=false;window.removeEventListener("message",listener);window.removeEventListener("beforeunload",warn);if(pending.current){clearTimeout(pending.current.timer);pending.current.reject(Error("Editor closed"));pending.current=null;}};
 },[]);
 function bridge(action:string,snapshot?:unknown){return new Promise<unknown>((resolve,reject)=>{const target=frame.current?.contentWindow;if(!target||pending.current){reject(Error("Editor unavailable"));return;}const id=crypto.randomUUID();const timer=setTimeout(()=>{if(pending.current?.id===id){pending.current=null;reject(Error("Editor did not respond"));}},8000);pending.current={id,resolve,reject,timer};target.postMessage({channel:"sovereign-draft-v1",id,action,snapshot},"*");});}
 async function run(action:string){
 if(lock.current)return;
 if(["new","open"].includes(action)&&!window.confirm("Replace current draft? Unsaved changes may be lost."))return;
 if(action==="delete"&&!window.confirm("Permanently delete selected encrypted project?"))return;
 lock.current=true;setBusy(true);setStatus("");
 try{
 if(action==="new"){setOpened("");setSelected("");setTitle("");setRevision(v=>v+1);setStatus("New draft");return;}
 if(action==="open"){const d=await api(selected);await bridge("restore",d.record.project);setOpened(selected);setTitle(d.record.title);setStatus("Draft restored");return;}
 if(action==="delete"){await api(undefined,{action,id:selected});if(opened===selected)setOpened("");setSelected("");}
 else if(action==="rename"||action==="duplicate"){const d=await api(selected);const result=await api(undefined,{action:action==="rename"?"update":"create",id:selected,title:action==="rename"?title:d.record.title.slice(0,150)+" copy",project:d.record.project});if(action==="duplicate")setSelected(result.id);}
 else {const project=await bridge("export");const d=await api(undefined,{action,id:opened,title,project});setOpened(d.id);setSelected(d.id);}
 await refresh();setStatus(action==="delete"?"Deleted":"Encrypted project saved");
 }catch(e){setStatus(e instanceof Error?e.message:"Request failed");}finally{lock.current=false;setBusy(false);}
 }
 return <section className="space-y-3"><div className="rounded-xl border border-cyan-500/40 bg-slate-900 p-4 space-y-3"><h2 className="text-lg font-semibold text-cyan-200">Private Encrypted Project Library</h2><p className="text-sm text-slate-300">Drafts only. Titles are decrypted when opened. Save before leaving.</p><div className="flex flex-wrap gap-2"><select aria-label="Saved projects" value={selected} onChange={e=>setSelected(e.target.value)} disabled={busy} className="bg-slate-950 border rounded p-2"><option value="">Select encrypted project</option>{entries.map(p=><option key={p.id} value={p.id}>{p.id.slice(0,8)} · {String(p.updated_at)}</option>)}</select><input aria-label="Project title" value={title} maxLength={160} disabled={busy} onChange={e=>setTitle(e.target.value)} className="bg-slate-950 border rounded p-2" placeholder="Project title"/></div><div className="flex flex-wrap gap-2">{[["new","New",false],["create","Save As",!title.trim()],["update","Save",!opened||!title.trim()],["open","Open",!selected],["rename","Rename",!selected||!title.trim()],["duplicate","Duplicate",!selected],["delete","Delete",!selected]].map(([a,label,disabled])=><button key={String(a)} type="button" disabled={busy||Boolean(disabled)} onClick={()=>void run(String(a))} className="rounded border border-cyan-600 px-3 py-2 disabled:opacity-40 hover:bg-cyan-950">{label}</button>)}</div><p role="status">{status}</p></div><iframe key={revision} ref={frame} title="Sovereign ID Studio" src="/api/member/sovereign-identification/editor" sandbox="allow-scripts" referrerPolicy="no-referrer" className="h-[80vh] min-h-[480px] w-full rounded-xl border border-cyan-500/40 bg-slate-900"/></section>;
}
