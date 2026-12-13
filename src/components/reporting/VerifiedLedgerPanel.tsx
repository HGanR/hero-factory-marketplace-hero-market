"use client";
import {useEffect,useState} from "react";
import {useFinancialReadinessOptional} from "@/components/financial-readiness/FinancialReadinessProvider";
import type {LedgerSnapshot} from "@/lib/accounting/encrypted-ledger";
export function VerifiedLedgerPanel({mode}:{mode:"transactions"|"spreadsheet"|"banker"}){
 const ledger=useFinancialReadinessOptional()?.ledger;
 const [snapshot,setSnapshot]=useState<LedgerSnapshot|null>(null);
 const [error,setError]=useState("");
 const [refresh,setRefresh]=useState(0);
 const [entity,setEntity]=useState("");
 const [exporting,setExporting]=useState(false);
 const [exportError,setExportError]=useState("");
 const entities=Array.from(new Set(snapshot?.records.flatMap(r=>r.allocations.map(a=>a.entityId))??[])).sort();
 const entityTotals=new Map<string,{deposit:bigint;withdrawal:bigint}>();
 for(const r of snapshot?.records??[])for(const a of r.allocations){if(entity&&a.entityId!==entity)continue;const key=JSON.stringify([a.entityId,r.source.currency]);const t=entityTotals.get(key)??{deposit:0n,withdrawal:0n};t[r.source.direction]+=BigInt(a.amountCents);entityTotals.set(key,t); }
 useEffect(()=>{let active=true;setSnapshot(null);setError("");if(ledger)ledger.load().then(r=>{if(active)setSnapshot(r.snapshot);}).catch(()=>{if(active)setError("Unable to retrieve encrypted ledger.");});return()=>{active=false;};},[ledger,refresh]);
 const totals=new Map<string,{deposit:bigint;withdrawal:bigint}>();
 for(const record of snapshot?.records??[]){const s=record.source;const t=totals.get(s.currency)??{deposit:0n,withdrawal:0n};t[s.direction]+=BigInt(s.amountCents);totals.set(s.currency,t);}
 const money=(c:bigint)=>{const a=c<0n?-c:c;return (c<0n?"-":"")+(a/100n).toString()+"."+(a%100n).toString().padStart(2,"0");};
 async function exportWorkbook(){
 if(!ledger||exporting)return;
 setExporting(true);setExportError("");
 try{
 const XLSX=await import("xlsx");
 const {snapshot:fresh}=await ledger.load();
 const rows=fresh.records.flatMap(r=>r.allocations.filter(a=>!entity||a.entityId===entity).map(a=>({"Date":r.source.date,"Description":r.source.description,"Entity":a.entityId,"Classification":a.classification,"Direction":r.source.direction,"Currency":r.source.currency,"Allocated cents":a.amountCents,"Allocated amount":a.amountCents/100,"Source transaction":r.source.id,"Document fingerprint":r.source.sourceDocumentId,"Source row":r.source.sourceRow,"Account":r.source.accountId})));
 if(!rows.length)throw new Error("No records");
 const wb=XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(rows),"Allocations");
 const grouped=new Map<string,{deposit:bigint;withdrawal:bigint}>();
 for(const row of rows){const k=JSON.stringify([row.Entity,row.Currency]);const t=grouped.get(k)??{deposit:0n,withdrawal:0n};t[row.Direction]+=BigInt(row["Allocated cents"]);grouped.set(k,t);}
 XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(Array.from(grouped,([k,t])=>{const [Entity,Currency]=JSON.parse(k);return {Entity,Currency,Deposits:money(t.deposit),Withdrawals:money(t.withdrawal),"Net cash movement":money(t.deposit-t.withdrawal)};})),"Entity totals");
 XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([["Reviewed ledger export"],["Entity scope",entity||"All entities"],["Amounts are member-reviewed, not tax determinations."],["Net cash movement is not taxable profit."],["This downloaded file is not encrypted."]]),"Read me");
 XLSX.writeFile(wb,"eleanor-reviewed-ledger.xlsx");
 }catch{setExportError("Unable to export reviewed ledger.");}finally{setExporting(false);}
 }
 return <section className="rounded-xl border border-cyan-800 p-4 space-y-3">
 <h2 className="font-semibold">Reviewed financial ledger — {mode}</h2>
 <button type="button" className="text-cyan-300" disabled={!ledger} onClick={()=>setRefresh(v=>v+1)}>Refresh ledger</button>
 <p role="status">{error||(!ledger?"Ledger session unavailable":!snapshot?"Loading encrypted records…":snapshot.records.length+" reviewed source transactions")}</p>
 {snapshot&&<p className="text-xs">All-source totals (not filtered by entity)</p>}
 {snapshot&&Array.from(totals,([currency,t])=><p key={currency}>{currency}: deposits {money(t.deposit)} · withdrawals {money(t.withdrawal)} · net cash movement {money(t.deposit-t.withdrawal)}</p>)}
 {snapshot&&<><label className="block text-sm">Entity filter <select className="bg-slate-900 border rounded p-2" value={entity} onChange={e=>setEntity(e.target.value)}><option value="">All entities</option>{entities.map(e=><option key={e} value={e}>{e}</option>)}</select></label><div className="overflow-auto"><table className="w-full text-sm"><thead><tr><th>Entity</th><th>Currency</th><th>Deposits</th><th>Withdrawals</th><th>Net movement</th></tr></thead><tbody>{Array.from(entityTotals,([key,t])=>{const [name,currency]=JSON.parse(key);return <tr key={key}><td>{name}</td><td>{currency}</td><td>{money(t.deposit)}</td><td>{money(t.withdrawal)}</td><td>{money(t.deposit-t.withdrawal)}</td></tr>;})}</tbody></table></div></>}
 {snapshot&&mode!=="banker"&&<div className="overflow-auto max-h-96"><table className="w-full text-sm"><thead><tr><th>Date</th><th>Description</th><th>Entity</th><th>Classification</th><th>Direction</th><th>Allocated amount</th></tr></thead><tbody>{snapshot.records.flatMap(r=>r.allocations.map((a,i)=>({a,i})).filter(({a})=>!entity||a.entityId===entity).map(({a,i})=><tr key={r.source.id+":"+i}><td>{r.source.date}</td><td>{r.source.description}</td><td>{a.entityId}</td><td>{a.classification}</td><td>{r.source.direction}</td><td>{r.source.currency} {money(BigInt(a.amountCents))}</td></tr>))}</tbody></table></div>}
 {mode==="spreadsheet"&&ledger&&snapshot&&<><button type="button" disabled={exporting||!snapshot.records.length} className="rounded border border-cyan-500 p-2" onClick={exportWorkbook}>{exporting?"Preparing…":"Download reviewed ledger XLSX"}</button><p className="text-xs">Exports the selected entity scope, separate from the original workbook template. Download is unencrypted.</p>{exportError&&<p role="alert">{exportError}</p>}</>}
 <p className="text-xs text-slate-400">Reviewed records only; completeness and bank reconciliation are not established. Net cash movement is not taxable profit or an account balance.</p>
 </section>;
}
