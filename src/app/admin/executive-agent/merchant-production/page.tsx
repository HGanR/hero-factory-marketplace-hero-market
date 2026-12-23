"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
const api="/api/admin/executive-agent/merchant-production";
type Job={id:string;brief:{businessName:string};state:string;localProjectId:string|null};
export default function MerchantProductionPage(){
 const [jobs,setJobs]=useState<Job[]>([]),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 const requestId=useRef<string|null>(null);
 async function refresh(){try{const r=await fetch(api,{cache:"no-store"});const b=await r.json();if(!r.ok)throw Error(b.error);setJobs(b.jobs);}catch(e){setMessage(e instanceof Error?e.message:"Queue unavailable.");}}
 useEffect(()=>{void refresh();},[]);
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy)return;setBusy(true);setMessage("");
  const form=e.currentTarget;const f=new FormData(form);
  const b={businessName:f.get("businessName"),location:f.get("location"),officialWebsite:f.get("officialWebsite"),objective:f.get("objective"),fidelity:f.get("fidelity"),identityConfirmed:f.get("confirmed")==="on"};
  requestId.current??=crypto.randomUUID();
  try{const r=await fetch(api,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({operation:"submit",requestId:requestId.current,brief:b,confirmed:true})});const data=await r.json();if(!r.ok)throw Error(data.error);
   setMessage("Private intake queued. No model has been built.");requestId.current=null;form.reset();await refresh();
  }catch(e){setMessage(e instanceof Error?e.message:"Request not confirmed. Retry the same brief.");}finally{setBusy(false);}
 }
 async function cancel(id:string){setBusy(true);try{const r=await fetch(api,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({operation:"cancel",requestId:id})});const data=await r.json();if(!r.ok)throw Error(data.error);await refresh();}catch(e){setMessage(e instanceof Error?e.message:"Cancellation not confirmed.");}finally{setBusy(false);}}
 const field="block w-full rounded border border-cyan-900 bg-slate-950 p-3 text-white";
 return <main className="min-h-screen bg-slate-950 text-slate-100 p-6"><div className="mx-auto max-w-3xl space-y-6">
  <a href="/admin/executive-agent" className="text-cyan-300">← Executive Admin</a>
  <h1 className="text-3xl font-semibold">Merchant Production</h1>
  <p className="text-slate-300">Request a private merchant intake for paired SKIPPER Desktop. Reference uploads and actual production approval remain local for this milestone.</p>
  <form onSubmit={submit} className="space-y-4 rounded-xl border border-cyan-800 bg-slate-900/80 p-5">
   <label className="block">Business name<input className={field} name="businessName" maxLength={160} required/></label>
   <label className="block">City or business address<input className={field} name="location" maxLength={300} required/></label>
   <label className="block">Official website<input className={field} type="url" name="officialWebsite" maxLength={2048} required/></label>
   <label className="block">Project instruction<textarea className={field} name="objective" maxLength={2000} rows={4} required placeholder="Describe the commercial showroom or city project."/></label>
   <label className="block">Design approach<select className={field} name="fidelity"><option value="concept-redesign">Concept redesign</option><option value="faithful-reconstruction">Faithful reconstruction</option></select></label>
   <label className="flex items-center gap-2"><input type="checkbox" name="confirmed" required/> I confirm the business identity and authorize private intake only.</label>
   <button disabled={busy} className="rounded-full border border-cyan-400 bg-cyan-950 px-5 py-2 disabled:opacity-50">Send to SKIPPER</button>
  </form>
  {message&&<p role="status" className="text-cyan-200">{message}</p>}
  <section className="space-y-3"><div className="flex justify-between items-center"><h2 className="text-xl">Production requests</h2><button className="text-cyan-300" onClick={()=>void refresh()}>Refresh</button></div>
  {jobs.length===0?<p className="text-slate-400">No confirmed requests shown.</p>:jobs.map(job=><div key={job.id} className="flex items-center justify-between gap-4 rounded border border-slate-700 p-3"><div><strong>{job.brief.businessName}</strong><p className="text-sm text-slate-300">{job.state==="imported"?"Intake received by Desktop — no build yet":job.state==="claimed"?"Desktop receiving":job.state}</p></div>{job.state==="queued"&&<button disabled={busy} onClick={()=>void cancel(job.id)} className="text-cyan-300">Cancel</button>}</div>)}</section>
 </div></main>;
}
