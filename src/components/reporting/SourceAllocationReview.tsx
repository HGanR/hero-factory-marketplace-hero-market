"use client";
import { useState } from "react";
import { useFinancialReadinessOptional } from "@/components/financial-readiness/FinancialReadinessProvider";
import { validateAllocations, type SourceTransaction, type EntityAllocation, type Classification } from "@/lib/accounting/entity-allocations";
const classifications: Classification[]=["unclassified","income","expense","gift","donation","loan","transfer","refund","distribution","capital_contribution","personal"];
type Draft={entityId:string;amount:string;classification:Classification};
function parseCents(value:string){if(!/^\d+(\.\d{1,2})?$/.test(value))return NaN;const [w,f=""]=value.split(".");return Number(w)*100+Number(f.padEnd(2,"0"));}
export function SourceAllocationReview({row}:{row:SourceTransaction}){
 const [drafts,setDrafts]=useState<Draft[]>([{entityId:"",amount:(row.amountCents/100).toFixed(2),classification:"unclassified"}]);
 const [confirmed,setConfirmed]=useState(false);
 const ledger=useFinancialReadinessOptional()?.ledger;
 const [saving,setSaving]=useState(false);
 const [saveMessage,setSaveMessage]=useState("");
 const allocations:EntityAllocation[]=drafts.map(d=>({entityId:d.entityId.trim(),amountCents:parseCents(d.amount),classification:d.classification,confirmed:true}));
 const errors=validateAllocations(row,allocations);
 function edit(i:number,patch:Partial<Draft>){setConfirmed(false);setSaveMessage("");setDrafts(prev=>prev.map((d,j)=>i===j?{...d,...patch}:d));}
 return <details className="rounded border border-slate-700 p-3">
 <summary className="cursor-pointer">{row.date} · {row.description} · {row.direction} · {row.currency} {(row.amountCents/100).toFixed(2)} — {confirmed?"Allocation reviewed":"Review allocation"}</summary>
 <p className="text-xs text-slate-400 break-all">Source {row.sourceDocumentId} / {row.sourceRow}</p>
 {drafts.map((d,i)=><div key={i} className="grid gap-2 py-2 sm:grid-cols-4">
 <input className="bg-slate-900 border rounded p-2" aria-label="Entity name or ID" placeholder="Entity name or ID" value={d.entityId} onChange={e=>edit(i,{entityId:e.target.value})}/>
 <input className="bg-slate-900 border rounded p-2" aria-label="Allocated amount" inputMode="decimal" value={d.amount} onChange={e=>edit(i,{amount:e.target.value})}/>
 <select className="bg-slate-900 border rounded p-2" aria-label="Classification" value={d.classification} onChange={e=>edit(i,{classification:e.target.value as Classification})}>{classifications.map(c=><option key={c} value={c}>{c.replaceAll("_"," ")}</option>)}</select>
 <button type="button" disabled={drafts.length===1} onClick={()=>{setConfirmed(false);setDrafts(prev=>prev.filter((_,j)=>j!==i));}}>Remove split</button>
 </div>)}
 <button type="button" className="mr-4 text-cyan-300" onClick={()=>{setConfirmed(false);setDrafts(prev=>[...prev,{entityId:"",amount:"",classification:"unclassified"}]);}}>Add entity split</button>
 <button type="button" className="text-cyan-300 disabled:opacity-40" disabled={errors.length>0||saving} onClick={()=>setConfirmed(true)}>Confirm allocation locally</button>
 {errors.length>0&&<p className="text-xs text-amber-200">{[...new Set(errors)].join("; ")}</p>}
 <button type="button" className="ml-4 text-cyan-300 disabled:opacity-40" disabled={!ledger||!confirmed||errors.length>0||saving} onClick={async()=>{if(!ledger||!confirmed||errors.length||saving)return;setSaving(true);setSaveMessage("");try{await ledger.save(row,allocations);setSaveMessage("Saved to encrypted ledger");}catch{setSaveMessage("Save could not be confirmed. Reload ledger before retrying.");}finally{setSaving(false);}}}>{saving?"Saving…":"Save to encrypted ledger"}</button>
 <p role="status" className="text-xs text-slate-300">{saveMessage||(!ledger?"An unlocked financial vault session is required for saving.":"Confirm the allocation before saving.")}</p>
 <p className="text-xs text-slate-400">Classification is not a tax determination.</p>
 </details>;
}
