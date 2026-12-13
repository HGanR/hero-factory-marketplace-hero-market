"use client";
import Link from "next/link";
import {useEffect,useState} from "react";
import {useFinancialReadiness} from "@/components/financial-readiness/FinancialReadinessProvider";
import {ENTITY_KINDS,type EntityProfile,type LedgerSnapshot} from "@/lib/accounting/encrypted-ledger";
export default function EntitiesPage(){
 const {ledger}=useFinancialReadiness();
 const [snapshot,setSnapshot]=useState<LedgerSnapshot|null>(null);
 const [id,setId]=useState("");
 const [name,setName]=useState("");
 const [kind,setKind]=useState<EntityProfile["kind"]>("Individual");
 const [tax,setTax]=useState("");
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 useEffect(()=>{let active=true;setSnapshot(null);if(ledger)ledger.load().then(r=>{if(active)setSnapshot(r.snapshot);}).catch(()=>{if(active)setMessage("Unable to load encrypted registry. Lock and reopen the vault.");});return()=>{active=false;};},[ledger]);
 const profiles=snapshot?.entities??[];
 const legacy=Array.from(new Set(snapshot?.records.flatMap(r=>r.allocations.map(a=>a.entityId))??[])).filter(i=>!profiles.some(p=>p.id===i));
 function edit(p:EntityProfile){setId(p.id);setName(p.name);setKind(p.kind);setTax(p.taxClassification);setMessage("");}
 async function save(e:React.FormEvent){e.preventDefault();if(!ledger||!snapshot||busy||!name.trim())return;setBusy(true);setMessage("");try{await ledger.saveEntity({id:id||crypto.randomUUID(),name:name.trim(),kind,taxClassification:tax.trim()});setSnapshot((await ledger.load()).snapshot);setId("");setName("");setTax("");setMessage("Entity profile saved.");}catch{setMessage("Save not confirmed. Reload the registry before retrying.");}finally{setBusy(false);}}
 const field="block w-full rounded-xl border border-cyan-400/60 bg-[#09172b] p-3 text-white";
 return <main className="financial-holo-hub mx-auto max-w-5xl space-y-6 p-6 text-white">
 <Link href="/financial-readiness" className="text-cyan-300">← Financial Services Center</Link>
 <header className="rounded-2xl border border-cyan-300 bg-[#09172b]/90 p-6 shadow-[0_0_18px_#22d3ee55]"><p className="text-cyan-300 text-xs tracking-widest">TROO TOWN · ELEANOR™</p><h1 className="text-3xl font-bold">Entity Management</h1><p>Private financial profiles. Legal structure and tax classification are recorded separately.</p></header>
 {!snapshot?<p role="status">{message||"Loading encrypted entity registry…"}</p>:<>
 <section className="rounded-2xl border border-cyan-400 bg-[#09172b]/90 p-6"><h2 className="text-xl font-semibold">{id?"Edit or associate entity":"Register entity"}</h2>
 <form onSubmit={save} className="mt-4 space-y-4"><fieldset disabled={busy} className="space-y-4"><label className="block">Entity name<input className={field} required maxLength={200} value={name} onChange={e=>setName(e.target.value)}/></label><label className="block">Legal structure<select className={field} value={kind} onChange={e=>setKind(e.target.value as EntityProfile["kind"])}>{ENTITY_KINDS.map(k=><option key={k}>{k}</option>)}</select></label><label className="block">Tax classification (optional, member supplied)<input className={field} maxLength={200} value={tax} onChange={e=>setTax(e.target.value)}/></label><button className="rounded-xl border border-cyan-300 bg-cyan-900 px-5 py-3" type="submit">{busy?"Saving…":"Save entity profile"}</button> <button type="button" onClick={()=>{setId("");setName("");setTax("");setKind("Individual");}}>Clear</button></fieldset></form><p role="status">{message}</p></section>
 <section className="rounded-2xl border border-cyan-400 bg-[#09172b]/90 p-6"><h2 className="text-xl">Registered entities</h2>{profiles.length===0&&<p>No profiles registered.</p>}{profiles.map(p=><div key={p.id} className="my-3 rounded-xl border border-cyan-700 p-4"><strong>{p.name}</strong><p>{p.kind} · {p.taxClassification||"Tax classification not supplied"}</p><p className="break-all text-xs text-slate-400">ID: {p.id}</p><button disabled={busy} onClick={()=>edit(p)} className="text-cyan-300">Edit profile</button></div>)}</section>
 {legacy.length>0&&<section className="rounded-2xl border border-cyan-400 bg-[#09172b]/90 p-6"><h2 className="text-xl">Existing accounting labels</h2><p>Associate a profile without changing historical allocations. Confirm the legal structure before saving.</p>{legacy.map(i=><div key={i} className="flex flex-wrap justify-between gap-2 py-3"><span>{i}</span><button disabled={busy} className="text-cyan-300" onClick={()=>edit({id:i,name:i,kind:"Individual",taxClassification:""})}>Associate profile</button></div>)}</section>}
 </>}</main>;
}
