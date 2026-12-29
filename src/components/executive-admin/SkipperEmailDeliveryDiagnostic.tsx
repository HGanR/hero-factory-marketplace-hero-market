"use client";
import {useRef,useState} from "react";

type Evidence={recipient:string;registered:boolean;pending:boolean;verifiedConsent:boolean;campaignEligible:boolean;ambiguousAccount:boolean;
  suppressed:boolean;bounced:boolean;priorOutreach:boolean;testStatus:"not_attempted"|"accepted"|"review_required"};
const endpoint="/api/admin/executive-agent/email-delivery-diagnostic";

export function SkipperEmailDeliveryDiagnostic(){
  const [evidence,setEvidence]=useState<Evidence|null>(null);
  const [busy,setBusy]=useState(false);
  const [confirmed,setConfirmed]=useState(false);
  const [message,setMessage]=useState("");
  const inFlight=useRef(false);
  async function run(send:boolean){
    if(inFlight.current||(send&&(!confirmed||!evidence||evidence.testStatus!=="not_attempted")))return;
    inFlight.current=true;setBusy(true);setMessage("");
    try{
      const response=await fetch(endpoint,{method:send?"POST":"GET",credentials:"same-origin",cache:"no-store",
        ...(send?{headers:{"Content-Type":"application/json"},body:JSON.stringify({recipient:evidence?.recipient,confirmation:"I control this test inbox"})}:{}),
        signal:AbortSignal.timeout(send?85000:25000)});
      const data=await response.json();
      if(send){
        setConfirmed(false);setEvidence(null);
        setMessage(data.status==="accepted"?"Gmail accepted the test email. Check your inbox and spam folder. No campaign was activated.":
          data.status==="blocked"?"Test blocked. Check status again.":data.status==="mailbox_unavailable"?"Skipper's dedicated Gmail connection is unavailable.":
          "Delivery not confirmed. Check status; do not repeat an uncertain send.");
      }else if(response.ok&&typeof data.recipient==="string"){
        setEvidence(data);setConfirmed(false);
      }else{setEvidence(null);setMessage(data.error||"Diagnostic unavailable.");}
    }catch{setEvidence(null);setConfirmed(false);setMessage(send?"Delivery not confirmed. Check status; do not repeat an uncertain send.":"Diagnostic unavailable.");}
    finally{inFlight.current=false;setBusy(false);}
  }
  const permitted=evidence&&evidence.testStatus==="not_attempted"&&!evidence.suppressed&&!evidence.bounced&&!evidence.ambiguousAccount;
  return <details className="mt-3 rounded-lg border border-cyan-500/50 bg-slate-950/70 p-3 text-cyan-100">
    <summary className="cursor-pointer text-sm font-semibold">Live Email Delivery Test</summary>
    <p className="mt-2 text-xs text-slate-300">One non-marketing message to the configured test inbox. This does not enroll recipients or activate the campaign.</p>
    <button type="button" disabled={busy} onClick={()=>void run(false)} className="mt-3 rounded border border-cyan-500 px-3 py-2 text-xs hover:bg-cyan-900/50 disabled:opacity-50">{busy?"Checking…":"Check test inbox and campaign eligibility"}</button>
    {evidence&&<div className="mt-3 space-y-2 text-xs">
      <p>Test inbox: <strong>{evidence.recipient}</strong></p>
      <p>Campaign recipient: {evidence.campaignEligible?"Eligible preflight (not authorization)":!evidence.registered?"Not a unique registered account":!evidence.pending?"Not pending":evidence.suppressed?"Suppressed":evidence.bounced?"Previously bounced":evidence.priorOutreach?"Prior outreach exists":!evidence.verifiedConsent?"Verified opt-in enrollment not recorded":"Not eligible"}</p>
      <p>Diagnostic: {evidence.testStatus==="accepted"?"Gmail accepted":evidence.testStatus==="review_required"?"Attempt recorded — review required; no retry":"Not attempted"}</p>
      {permitted&&<>
        <label className="flex items-center gap-2"><input type="checkbox" disabled={busy} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I control this test inbox and authorize one diagnostic email.</label>
        <button type="button" disabled={busy||!confirmed} onClick={()=>void run(true)} className="rounded border border-amber-400 bg-amber-500/20 px-3 py-2 font-semibold text-amber-100 disabled:opacity-50">Send one live test email</button>
      </>}
    </div>}
    {message&&<p role="status" className="mt-3 text-xs text-amber-200">{message}</p>}
  </details>;
}
