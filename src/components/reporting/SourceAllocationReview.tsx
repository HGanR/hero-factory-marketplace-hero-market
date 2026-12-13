"use client";
import { useState,useEffect,useId } from "react";
import { useFinancialReadinessOptional } from "@/components/financial-readiness/FinancialReadinessProvider";
import { validateAllocations, type SourceTransaction, type EntityAllocation, type Classification } from "@/lib/accounting/entity-allocations";
const classifications: Classification[]=["unclassified","income","expense","gift","donation","loan","transfer","refund","distribution","capital_contribution","personal"];
type Draft={entityId:string;amount:string;classification:Classification};
function parseCents(value:string){if(!/^\d+(\.\d{1,2})?$/.test(value))return NaN;const [w,f=""]=value.split(".");return Number(w)*100+Number(f.padEnd(2,"0"));}
export function SourceAllocationReview({row,onConfirm}:{row:SourceTransaction;onConfirm?:(allocations:EntityAllocation[]|null)=>void}){
 const [drafts,setDrafts]=useState<Draft[]>([{entityId:"",amount:(row.amountCents/100).toFixed(2),classification:"unclassified"}]);
 const [confirmed,setConfirmed]=useState(false);
 const ledger=useFinancialReadinessOptional()?.ledger;
 const listId=useId();
 const [profiles,setProfiles]=useState<import("@/lib/accounting/encrypted-ledger").EntityProfile[]>([]);
 useEffect(()=>{let active=true;setProfiles([]);if(ledger)ledger.load().then(r=>{if(active)setProfiles(r.snapshot.entities??[]);}).catch(()=>{});return()=>{active=false;};},[ledger]);
 const [saving,setSaving]=useState(false);
 const [saveMessage,setSaveMessage]=useState("");
 const allocations:EntityAllocation[]=drafts.map(d=>({entityId:d.entityId.trim(),amountCents:parseCents(d.amount),classification:d.classification,confirmed:true}));
 const errors=validateAllocations(row,allocations);
 function edit(i:number,patch:Partial<Draft>){setConfirmed(false);onConfirm?.(null);setSaveMessage("");setDrafts(prev=>prev.map((d,j)=>i===j?{...d,...patch}:d));}
 return <details className="rounded border border-slate-700 p-3">
 <summary className="cursor-pointer">{row.date} · {row.description} · {row.direction} · {row.currency} {(row.amountCents/100).toFixed(2)} — {confirmed?"Allocation reviewed":"Review allocation"}</summary>
 <p className="text-xs text-slate-400 break-all">Source {row.sourceDocumentId} / {row.sourceRow}</p>
 <datalist id={listId}>{profiles.map(p=><option key={p.id} value={p.id}>{p.name} — {p.kind}</option>)}</datalist>
 {drafts.map((d,i)=><div key={i} className="grid gap-2 py-2 sm:grid-cols-4">
 <input className="bg-slate-900 border rounded p-2" list={listId} aria-label="Entity name or ID" placeholder="Entity name or ID" value={d.entityId} onChange={e=>edit(i,{entityId:e.target.value})}/>
 <input className="bg-slate-900 border rounded p-2" aria-label="Allocated amount" inputMode="decimal" value={d.amount} onChange={e=>edit(i,{amount:e.target.value})}/>
 <select className="bg-slate-900 border rounded p-2" aria-label="Classification" value={d.classification} onChange={e=>edit(i,{classification:e.target.value as Classification})}>{classifications.map(c=><option key={c} value={c}>{c.replaceAll("_"," ")}</option>)}</select>
 <button type="button" disabled={drafts.length===1} onClick={()=>{setConfirmed(false);onConfirm?.(null);setDrafts(prev=>prev.filter((_,j)=>j!==i));}}>Remove split</button>
 </div>)}
 <button type="button" className="mr-4 text-cyan-300" onClick={()=>{setConfirmed(false);onConfirm?.(null);setDrafts(prev=>[...prev,{entityId:"",amount:"",classification:"unclassified"}]);}}>Add entity split</button>
 <button type="button" className="text-cyan-300 disabled:opacity-40" disabled={errors.length>0||saving} onClick={()=>{setConfirmed(true);onConfirm?.(structuredClone(allocations));}}>Confirm allocation locally</button>
 {errors.length>0&&<p className="text-xs text-amber-200">{[...new Set(errors)].join("; ")}</p>}
 <button type="button" className="ml-4 text-cyan-300 disabled:opacity-40" disabled={true} >Save to encrypted ledger (pending reconciliation)</button>
 <p role="status" className="text-xs text-slate-300">{saveMessage||(!ledger?"An unlocked financial vault session is required for saving.":"Ledger posting is disabled pending statement reconciliation.")}</p>
 <p className="text-xs text-slate-400">Registered entities are suggested by name; their stable IDs are stored. Manual labels remain supported.</p>
 <p className="text-xs text-slate-400">Classification is not a tax determination.</p>
 </details>;
}
