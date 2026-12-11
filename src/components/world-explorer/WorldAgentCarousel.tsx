"use client";
import {useEffect,useState,useRef} from "react";
import Link from "next/link";
import {AgentIdentityCard} from "@/components/agents/AgentIdentityCard";
type Item={id:string;name:string;description:string|null;status:string;avatarUrl:string|null;worldId:string;worldName:string;buildingId:string};
export default function WorldAgentCarousel(){
 const [items,setItems]=useState<Item[]>([]);
 const [state,setState]=useState<"loading"|"ready"|"error">("loading");
 const [retry,setRetry]=useState(0);
 const rail=useRef<HTMLDivElement>(null);
 useEffect(()=>{const controller=new AbortController();setState("loading");fetch("/api/worlds/me/agents",{cache:"no-store",credentials:"include",signal:controller.signal}).then(async r=>{if(!r.ok)throw Error("Unavailable");const data=await r.json();if(!controller.signal.aborted){setItems(data.items??[]);setState("ready");}}).catch(()=>{if(!controller.signal.aborted){setItems([]);setState("error");}});return()=>controller.abort();},[retry]);
 return <section className="my-6 rounded-2xl border border-cyan-300/30 bg-slate-950/80 p-4 text-white shadow-[0_0_25px_#0891b225]">
 <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-semibold text-cyan-100">My AI Agents</h2><p className="text-sm text-white/70">Characters assigned to your worlds. Edit their identity in AI Agent Studio.</p></div><Link href="/app/agents" className="rounded-xl border border-cyan-300/50 px-4 py-2 text-cyan-100 hover:bg-cyan-500/20">Open AI Agent Studio</Link></div>
 {state==="loading"?<p role="status">Loading assigned agents…</p>:state==="error"?<p role="alert">Unable to load assigned agents. <button onClick={()=>setRetry(n=>n+1)} className="underline">Retry</button></p>:items.length===0?<p className="text-white/70">No agents assigned to your worlds yet.</p>:<><div className="mb-3 flex gap-2"><button aria-label="Previous cards" onClick={()=>rail.current?.scrollBy({left:-320,behavior:"smooth"})} className="rounded-lg border border-cyan-300/40 px-4 py-2">Previous</button><button aria-label="Next cards" onClick={()=>rail.current?.scrollBy({left:320,behavior:"smooth"})} className="rounded-lg border border-cyan-300/40 px-4 py-2">Next</button></div><div ref={rail} className="flex snap-x gap-4 overflow-x-auto p-2">{items.map(a=><div key={JSON.stringify([a.id,a.worldId,a.buildingId])} className="w-[280px] max-w-full shrink-0 snap-start"><AgentIdentityCard name={a.name} description={a.description} status={a.status} avatarUrl={a.avatarUrl}><p className="text-xs text-cyan-100">World: {a.worldName}</p><Link href={"/app/agents?agent="+encodeURIComponent(a.id)} className="block rounded-lg border border-cyan-300/40 p-2 text-center text-sm text-cyan-100 hover:bg-cyan-500/20">Edit in Studio</Link></AgentIdentityCard></div>)}</div></>}
 </section>;
}
