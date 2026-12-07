"use client";
import { useRef, useState } from "react";
import { normalizeFinancialCsv, type FinancialColumnMapping } from "@/lib/accounting/private-document-analysis";
import { categories, prepareTransactionReview, summarizeReviewedTransactions, type ReviewedTransaction, type Category } from "@/lib/accounting/private-transaction-review";

import { reportEntityAccounts, reconcileScopedStatement, type StatementScope } from "@/lib/accounting/private-entity-reporting";

import type { ReviewedSnapshot } from "@/lib/accounting/private-reviewed-ledger";
export function PrivateTransactionReview({read, signal, owner, documentId, save, restore}: {read:()=>Promise<ArrayBuffer>; signal:AbortSignal; owner:string; documentId:string; save:(snapshot:ReviewedSnapshot)=>Promise<string>; restore:(id:string)=>Promise<ReviewedSnapshot>}) {
  const operation=useRef(false);
  const [reportYear,setReportYear]=useState("2026");
  const [period,setPeriod]=useState("annual");
  const [currency,setCurrency]=useState("USD");
  const [snapshotId,setSnapshotId]=useState("");
  const [entityId,setEntityId]=useState("");
  const [accountId,setAccountId]=useState("");
  const [scope,setScope]=useState<StatementScope|null>(null);
  const [opening,setOpening]=useState("");
  const [closing,setClosing]=useState("");
  const [mapping,setMapping]=useState<FinancialColumnMapping>({date:0,description:1,amount:2,header:true,positiveMeans:"inflow"});
  const [rows,setRows]=useState<ReviewedTransaction[]>([]);
  const [rejected,setRejected]=useState<{row:number;reason:string}[]>([]);
  const [page,setPage]=useState(0);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [loaded,setLoaded]=useState(false);
  async function analyze(){
    if(busy || signal.aborted || !entityId.trim() || !accountId.trim())return;
    const selectedScope={owner,documentId,entityId:entityId.trim(),accountId:accountId.trim()};
    setScope(null);setOpening("");setClosing("");
    setBusy(true);setRows([]);setRejected([]);setLoaded(false);setMessage("");setPage(0);
    let bytes:ArrayBuffer|undefined;
    try {
      bytes=await read();signal.throwIfAborted();
      const result=normalizeFinancialCsv(bytes,mapping);
      setRows(prepareTransactionReview(result.transactions));setRejected(result.rejected);setScope(selectedScope);setLoaded(true);
    } catch {if(!signal.aborted)setMessage("Unable to analyze CSV. Check format and column mapping.");}
    finally {if(bytes)new Uint8Array(bytes).fill(0);if(!signal.aborted)setBusy(false);}
  }
  function edit(index:number, patch:Partial<Pick<ReviewedTransaction,"category"|"duplicateDisposition">>){
    if(!signal.aborted&&!operation.current)setRows(old=>old.map((row,i)=>i===index?{...row,...patch}:row));
  }
  let summary:ReturnType<typeof summarizeReviewedTransactions>|null=null;
  try{summary=summarizeReviewedTransactions(rows);}catch{}
  function parseBalance(value:string):number {
    if(!/^[+-]?\d{1,12}(?:\.\d{1,2})?$/.test(value.trim()))throw new Error("Invalid balance");
    const [whole,fraction=""]=value.trim().replace(/^[+-]/,"").split(".");
    return (Number(whole)*100+Number(fraction.padEnd(2,"0")))*(value.trim().startsWith("-")?-1:1);
  }
  let reconciliation:ReturnType<typeof reconcileScopedStatement>|null=null;
  if(loaded&&scope&&opening.trim()&&closing.trim()){
    try{reconciliation=reconcileScopedStatement({scope,rows,rejectedCount:rejected.length},{owner,documentId,entityId:entityId.trim(),accountId:accountId.trim()},parseBalance(opening),parseBalance(closing));}catch{}
  }
  let report:ReturnType<typeof reportEntityAccounts>["accounts"][number]|undefined;
  if(scope&&loaded&&summary?.complete&&summary.included&&reconciliation?.balanced&&/^[0-9]{4}$/.test(reportYear)){
    try{report=reportEntityAccounts([{scope,rows,rejectedCount:rejected.length}],owner,scope.entityId,Number(reportYear)).accounts[0];}catch{}
  }
  const reportPeriods=report?(period==="monthly"?report.monthly.map(p=>({label:"Month "+p.month,...p})):period==="quarterly"?report.quarterly.map(p=>({label:"Quarter "+p.quarter,...p})):[{label:reportYear,...report.annual}]):[];
  async function download(format: "xlsx"|"pdf"|"csv"|"json"|"docx"|"zip"){
    if(operation.current||busy||signal.aborted||!scope||!summary?.complete||!summary.included||!reconciliation?.balanced||!report)return;
    if(!window.confirm("Download unencrypted financial information to this device? Only share it with an authorized recipient."))return;
    operation.current=true;setBusy(true);setMessage("");
    try{
      const snapshot={statement:{scope,rows,rejectedCount:rejected.length},openingCents:parseBalance(opening),closingCents:parseBalance(closing),currency};
      const {createCpaDownload}=await import("@/lib/accounting/private-cpa-download");
      const {blob,filename}=format==="docx"||format==="zip"?await (await import("@/lib/accounting/private-cpa-package")).createCpaPackage(snapshot,owner,Number(reportYear),format,signal):await createCpaDownload(snapshot,owner,Number(reportYear),format,signal);
      signal.throwIfAborted();
      const url=URL.createObjectURL(blob);
      try{
        const link=document.createElement("a");link.href=url;link.download=filename;
        document.body.appendChild(link);try{link.click();}finally{link.remove();}
      }finally{setTimeout(()=>URL.revokeObjectURL(url),30000);}
      setMessage("Download requested. Check your browser downloads.");
    }catch{if(!signal.aborted)setMessage("Unable to generate financial export.");}
    finally{operation.current=false;if(!signal.aborted)setBusy(false);}
  }
  async function persist(){
    if(operation.current||busy||signal.aborted||!scope||!summary?.complete||!reconciliation?.balanced||!summary.included||!["USD","EUR","GBP","CAD","AUD"].includes(currency))return;
    operation.current=true;setBusy(true);setMessage("");
    try{
      const id=await save({statement:{scope,rows,rejectedCount:rejected.length},openingCents:parseBalance(opening),closingCents:parseBalance(closing),currency});
      signal.throwIfAborted();setSnapshotId(id);setMessage("Encrypted snapshot saved. Keep its reference for retrieval.");
    }catch{if(!signal.aborted)setMessage("Unable to confirm snapshot save.");}
    finally{operation.current=false;if(!signal.aborted)setBusy(false);}
  }
  async function resume(){
    if(operation.current||busy||signal.aborted||!snapshotId.trim())return;
    if(loaded&&!window.confirm("Replace current temporary review?"))return;
    operation.current=true;setBusy(true);setMessage("");
    try{
      const snap=await restore(snapshotId.trim());signal.throwIfAborted();
      const sc=snap.statement.scope;
      if(sc.owner!==owner||sc.documentId!==documentId)throw new Error("Scope mismatch");
      setEntityId(sc.entityId);setAccountId(sc.accountId);setScope(sc);setRows(snap.statement.rows);setRejected([]);
      setOpening((snap.openingCents/100).toFixed(2));setClosing((snap.closingCents/100).toFixed(2));setCurrency(snap.currency);setPage(0);setLoaded(true);setMessage("Encrypted snapshot restored.");
    }catch{if(!signal.aborted)setMessage("Unable to restore snapshot for this document.");}
    finally{operation.current=false;if(!signal.aborted)setBusy(false);}
  }
  return <section className="space-y-3 border rounded-lg p-4">
    <h4 className="font-semibold">Local CSV transaction review</h4>
    <p>Review locally; completed statements can be saved as encrypted snapshots. No upload or AI submission. Use ISO dates and signed decimal amounts. Column numbers start at 1.</p>
    <p>Assign a local entity reference and account alias. Do not enter bank account numbers or tax identifiers. These references are not verified against the entity registry.</p>
    <label className="block">Entity reference <input maxLength={128} value={entityId} disabled={busy||loaded} onChange={e=>setEntityId(e.target.value)}/></label>
    <label className="block">Account alias <input maxLength={128} value={accountId} disabled={busy||loaded} onChange={e=>setAccountId(e.target.value)}/></label>
    {loaded&&<button type="button" disabled={busy} onClick={()=>{if(window.confirm("Discard review and change assignment?")){setLoaded(false);setScope(null);setRows([]);setRejected([]);}}}>Change assignment</button>}
    {(["date","description","amount"] as const).map(key=><label key={key} className="block">{key} column <input type="number" min={1} max={256} disabled={busy||loaded} value={mapping[key]+1} onChange={e=>{setMapping(m=>({...m,[key]:Number(e.target.value)-1}));setLoaded(false);setRows([]);setRejected([]);}}/></label>)}
    <label><input type="checkbox" checked={mapping.header} disabled={busy||loaded} onChange={e=>{setMapping(m=>({...m,header:e.target.checked}));setLoaded(false);setRows([]);setRejected([]);}}/> First row is header</label>
    <label className="block">Positive amounts represent <select disabled={busy||loaded} value={mapping.positiveMeans} onChange={e=>{setMapping(m=>({...m,positiveMeans:e.target.value==="outflow"?"outflow":"inflow"}));setLoaded(false);setRows([]);setRejected([]);}}><option value="inflow">Inflow</option><option value="outflow">Outflow</option></select></label>
    <button type="button" disabled={busy||signal.aborted||!entityId.trim()||!accountId.trim()} onClick={()=>{if(!loaded||window.confirm("Replace current unsaved review?"))void analyze();}}>Analyze locally</button>
    <label className="block">Saved snapshot reference <input maxLength={36} disabled={busy} value={snapshotId} onChange={e=>setSnapshotId(e.target.value)}/></label>
    <button type="button" disabled={busy||!snapshotId.trim()} onClick={()=>void resume()}>Restore snapshot</button>
    <p role="status">{message}</p>
    {loaded&&scope&&<><p>Assigned to {scope.entityId} / {scope.accountId}</p><p>{rows.length} transactions; {rejected.length} rejected; {summary?.pending??"Unknown"} pending review. {summary?.excluded??0} excluded duplicates.</p>
    {rejected.length>0&&<details><summary>Rejected rows (first 100)</summary>{rejected.slice(0,100).map(r=><p key={r.row}>Row {r.row}: {r.reason}</p>)}</details>}
    <div className="overflow-x-auto"><table><thead><tr><th>Date</th><th>Description</th><th>Amount</th><th>Category</th><th>Duplicate</th></tr></thead><tbody>{rows.slice(page*50,page*50+50).map((r,i)=><tr key={r.row}><td>{r.date}</td><td className="break-all">{r.description}</td><td>{(r.cents/100).toFixed(2)}</td><td><select aria-label={"Category row "+r.row} value={r.category??""} onChange={e=>edit(page*50+i,{category:categories.includes(e.target.value as Category)?e.target.value as Category:null})}><option value="">Unreviewed</option>{categories.map(c=><option key={c} value={c}>{c.replace(/_/g," ")}</option>)}</select>{r.suggestion&&<small> Suggested: {r.suggestion}</small>}</td><td>{r.possibleDuplicate?<select aria-label={"Duplicate row "+r.row} value={r.duplicateDisposition??""} onChange={e=>edit(page*50+i,{duplicateDisposition:e.target.value==="include"?"include":e.target.value==="exclude"?"exclude":null})}><option value="">Resolve</option><option value="include">Include</option><option value="exclude">Exclude</option></select>:"—"}</td></tr>)}</tbody></table></div>
    <button type="button" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous</button> <button type="button" disabled={(page+1)*50>=rows.length} onClick={()=>setPage(p=>p+1)}>Next</button>
    <section className="border rounded-lg p-3 space-y-2">
      <h5 className="font-semibold">Statement reconciliation</h5>
      <p>Enter balances from the same account statement, using signed decimal amounts in its currency.</p>
      <label className="block">Opening balance <input inputMode="decimal" maxLength={16} disabled={busy} value={opening} onChange={e=>setOpening(e.target.value)}/></label>
      <label className="block">Closing balance <input inputMode="decimal" maxLength={16} disabled={busy} value={closing} onChange={e=>setClosing(e.target.value)}/></label>
      {reconciliation?<div role="status">
        <p>Net movement: {(reconciliation.movementCents/100).toFixed(2)}</p>
        <p>Expected closing balance: {(reconciliation.expectedClosingCents/100).toFixed(2)}</p>
        <p>Difference (actual minus expected): {(reconciliation.differenceCents/100).toFixed(2)}</p>
        <p>Unresolved duplicates: {reconciliation.unresolved}; rejected rows: {reconciliation.rejectedCount}</p>
        <p>{reconciliation.balanced?"Statement balances mathematically.":"Statement not reconciled."}</p>
      </div>:<p>Enter valid opening and closing balances to reconcile.</p>}
      <p>{summary?.complete&&reconciliation?.balanced&&rows.length>0&&summary.included>0?"Classification and arithmetic reconciliation complete. Independent statement verification still required.":"Review not ready for reporting."}</p>
      <label>Currency <select disabled={busy} value={currency} onChange={e=>setCurrency(e.target.value)}>{["USD","EUR","GBP","CAD","AUD"].map(c=><option key={c}>{c}</option>)}</select></label>
      <button type="button" disabled={busy||!summary?.complete||!summary.included||!reconciliation?.balanced} onClick={()=>void persist()}>Save encrypted snapshot</button>
    </section>
    <section className="border rounded-lg p-3 space-y-2">
      <h5 className="font-semibold">Statement financial reports</h5>
      <p>Single reviewed statement only. Calendar periods, {currency}. Cash movements by approved classification; not a profit and loss statement or tax return. No aggregation across saved snapshots.</p>
      <label>Calendar year <input inputMode="numeric" maxLength={4} disabled={busy} value={reportYear} onChange={e=>setReportYear(e.target.value)}/></label>
      <label>Period <select value={period} onChange={e=>setPeriod(e.target.value)}><option value="annual">Annual</option><option value="quarterly">Quarterly</option><option value="monthly">Monthly</option></select></label>
      <div className="border rounded p-3 space-y-2">
        <h6 className="font-semibold">CPA and tax preparer downloads</h6>
        <p>Exports include this statement only. Files are unencrypted after download. No IRS submission or external transmission.</p>
        {(["xlsx","pdf","csv","json","docx","zip"] as const).map(format=><button key={format} type="button" disabled={busy||!report||signal.aborted} onClick={()=>void download(format)} className="border rounded px-3 py-2 mr-2">Download {format.toUpperCase()}</button>)}
      </div>
      {!report?<p>Complete classification and reconciliation before reporting.</p>:<>
        <p>Transactions outside selected year: {report.outsideYear}</p>
        {reportPeriods.map(p=><details key={p.label} open={period==="annual"}><summary>{p.label} — {p.included} included transactions</summary>
          <table className="w-full"><thead><tr><th>Classification</th><th>Inflows</th><th>Outflows</th></tr></thead><tbody>{categories.map(c=><tr key={c}><td>{c.replace(/_/g," ")}</td><td>{(p.totals[c].inflowCents/100).toFixed(2)}</td><td>{(p.totals[c].outflowCents/100).toFixed(2)}</td></tr>)}</tbody></table>
          <p>Excluded duplicates: {p.excluded}</p>
        </details>)}
      </>}
    </section></>}
  </section>;
}
