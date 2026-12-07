"use client";
import { useEffect, useRef, useState } from "react";
import { analyzeEphemeralFinancialCsv } from "@/lib/accounting/ephemeral-financial-analysis";
import { PrivateDocumentVault } from "./PrivateDocumentVault";

function TemporaryCsv() {
  const [result,setResult]=useState<ReturnType<typeof analyzeEphemeralFinancialCsv>|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  const [positiveMeans,setPositiveMeans]=useState<"inflow"|"outflow">("inflow");
  const generation=useRef(0);
  useEffect(()=>()=>{generation.current++;},[]);
  function clear(){generation.current++;setResult(null);setError(false);setBusy(false);}
  async function process(file:File){
    const id=++generation.current;
    setResult(null);setError(false);setBusy(true);
    let buffer:ArrayBuffer|undefined;
    try {
      if(!file.name.toLowerCase().endsWith(".csv")||!file.size||file.size>2*1024*1024)throw new Error();
      buffer=await file.arrayBuffer();
      if(id!==generation.current)return;
      const output=analyzeEphemeralFinancialCsv(buffer,{date:0,description:1,amount:2,header:true,positiveMeans});
      if(id===generation.current)setResult(output);
    } catch {if(id===generation.current)setError(true);}
    finally {if(buffer)new Uint8Array(buffer).fill(0);if(id===generation.current)setBusy(false);}
  }
  return <section className="studio-tile p-4 space-y-4">
    <h3 className="text-lg font-semibold">Temporary CSV processing</h3>
    <p>This experimental local workflow does not save the original or send it to Eleanor. Use synthetic records only until security validation is complete.</p>
    <p>CSV must have a header followed by date (YYYY-MM-DD), description and decimal amount in the first three columns. Descriptions are excluded from results. Maximum 2 MB.</p>
    <label>Positive amounts mean <select value={positiveMeans} disabled={busy} onChange={e=>{clear();setPositiveMeans(e.target.value==="outflow"?"outflow":"inflow");}}><option value="inflow">Money received</option><option value="outflow">Money paid</option></select></label>
    <label className="block">Select CSV <input type="file" accept=".csv,text/csv" disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void process(file);}}/></label>
    <button type="button" onClick={clear}>Discard temporary results</button>
    <div role="status">{busy?"Processing locally…":error?"Unable to process CSV. Check the format and size.":result?"Local processing completed.":""}</div>
    {result&&<div className="space-y-2"><h4>Processing summary (not independent audit evidence)</h4><p>Accepted rows: {result.receipt.acceptedCount} · Rejected rows: {result.receipt.rejectedCount}</p><p>Original persistence and network submission are not performed by this processor. Results are held in this view until discarded or closed.</p></div>}
  </section>;
}
export function FinancialPrivacyModes(){
  const [mode,setMode]=useState<"temporary"|"vault">("temporary");
  return <div className="space-y-4">
    <div className="studio-launch-grid">
      <button type="button" className="studio-launch-card" aria-pressed={mode==="temporary"} onClick={()=>setMode("temporary")}><span className="studio-launch-title">Temporary processing</span><span className="studio-launch-description">Local CSV analysis without saving originals (default)</span></button>
      <button type="button" className="studio-launch-card" aria-pressed={mode==="vault"} onClick={()=>setMode("vault")}><span className="studio-launch-title">Encrypted vault storage</span><span className="studio-launch-description">Explicitly retain encrypted documents on this device</span></button>
    </div>
    {mode==="temporary"?<TemporaryCsv/>:<PrivateDocumentVault/>}
  </div>;
}
