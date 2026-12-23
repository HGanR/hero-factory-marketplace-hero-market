"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
const api="/api/admin/executive-agent/merchant-production";
type Job={id:string;brief:{businessName?:string;kind?:string;cityName?:string};state:string;localProjectId:string|null;progress?:{state:string;completed:number;total:number}|null};
async function referenceThumbnail(file:File){
 if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>8*1024*1024)throw Error("Choose a JPEG, PNG or WebP reference up to 8 MB.");
 const bitmap=await createImageBitmap(file);
 try{
  if(bitmap.width*bitmap.height>16000000||Math.min(bitmap.width,bitmap.height)<16)throw Error("Reference dimensions are unsupported.");
  const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d");if(!ctx)throw Error("Image processing unavailable.");
  for(const size of [768,512,384,256]){
   const scale=Math.min(1,size/Math.max(bitmap.width,bitmap.height));
   canvas.width=Math.max(16,Math.round(bitmap.width*scale));canvas.height=Math.max(16,Math.round(bitmap.height*scale));
   ctx.fillStyle="#101827";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
   for(const q of [.82,.65,.45]){const data=canvas.toDataURL("image/jpeg",q).split(",")[1];if(data&&data.length<=48000)return data;}
  }
  throw Error("Reference could not be compressed.");
 }finally{bitmap.close();}
}
export default function MerchantProductionPage(){
 const [jobs,setJobs]=useState<Job[]>([]),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 const requestId=useRef<string|null>(null),civilId=useRef<string|null>(null);
 async function refresh(){try{const r=await fetch(api,{cache:"no-store"});const b=await r.json();if(!r.ok)throw Error(b.error);setJobs(b.jobs);}catch(e){setMessage(e instanceof Error?e.message:"Queue unavailable.");}}
 useEffect(()=>{void refresh();const timer=setInterval(()=>void refresh(),30000);return ()=>clearInterval(timer);},[]);
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy)return;setBusy(true);setMessage("");
  const form=e.currentTarget;const f=new FormData(form);
  const b={businessName:f.get("businessName"),location:f.get("location"),officialWebsite:f.get("officialWebsite"),objective:f.get("objective"),fidelity:f.get("fidelity"),identityConfirmed:f.get("confirmed")==="on"};
  requestId.current??=crypto.randomUUID();
  try{const r=await fetch(api,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({operation:"submit",requestId:requestId.current,brief:b,confirmed:true})});const data=await r.json();if(!r.ok)throw Error(data.error);
   setMessage("Private intake queued. No model has been built.");requestId.current=null;form.reset();await refresh();
  }catch(e){setMessage(e instanceof Error?e.message:"Request not confirmed. Retry the same brief.");}finally{setBusy(false);}
 }
 async function submitCivil(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy)return;setBusy(true);setMessage("");
  const form=e.currentTarget,f=new FormData(form);
  const buildings=String(f.get("buildings")||"").split(/\r?\n/).filter(line=>line.trim()).map(line=>{const [name,floors,...extra]=line.split("|");return {name:name.trim(),floors:extra.length!==0&&extra.length!==2?0:Number(floors),...(extra.length===2?{width:Number(extra[0]),depth:Number(extra[1])}:{})};});
  const brief={kind:"civil-concept",cityName:String(f.get("cityName")||"").trim(),buildings,glass:f.get("glass"),neon:f.get("neon")==="on"};
  civilId.current??=crypto.randomUUID();
  try{const file=f.get("referenceImage");const referenceImage=file instanceof File&&file.size?await referenceThumbnail(file):undefined;const r=await fetch(api,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({operation:"submit",requestId:civilId.current,brief:{...brief,...(referenceImage?{referenceImage}:{})},confirmed:f.get("civilConfirmed")==="on"})});const data=await r.json();if(!r.ok)throw Error(data.error);
   setMessage("Private Civil Mode build queued for paired SKIPPER Desktop.");civilId.current=null;form.reset();await refresh();
  }catch(e){setMessage(e instanceof Error?e.message:"City request not confirmed. Retry the same brief.");}finally{setBusy(false);}
 }
 async function cancel(id:string){setBusy(true);try{const r=await fetch(api,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({operation:"cancel",requestId:id})});const data=await r.json();if(!r.ok)throw Error(data.error);await refresh();}catch(e){setMessage(e instanceof Error?e.message:"Cancellation not confirmed.");}finally{setBusy(false);}}
 const field="block w-full rounded border border-cyan-900 bg-slate-950 p-3 text-white";
 return <main className="min-h-screen bg-slate-950 text-slate-100 p-6"><div className="mx-auto max-w-3xl space-y-6">
  <a href="/admin/executive-agent" className="text-cyan-300">← Executive Admin</a>
  <h1 className="text-3xl font-semibold">Grand Entail Production</h1>
  <a href="#civil-mode" className="text-cyan-300">Civil Engineer Mode</a>
  <p className="text-slate-300">Request a private merchant intake for paired SKIPPER Desktop. Merchant reference uploads and actual production approval remain local.</p>
  <h2 className="text-xl font-semibold">Merchant Production</h2>
  <form onSubmit={submit} className="space-y-4 rounded-xl border border-cyan-800 bg-slate-900/80 p-5">
   <label className="block">Business name<input className={field} name="businessName" maxLength={160} required/></label>
   <label className="block">City or business address<input className={field} name="location" maxLength={300} required/></label>
   <label className="block">Official website<input className={field} type="url" name="officialWebsite" maxLength={2048} required/></label>
   <label className="block">Project instruction<textarea className={field} name="objective" maxLength={2000} rows={4} required placeholder="Describe the commercial showroom or city project."/></label>
   <label className="block">Design approach<select className={field} name="fidelity"><option value="concept-redesign">Concept redesign</option><option value="faithful-reconstruction">Faithful reconstruction</option></select></label>
   <label className="flex items-center gap-2"><input type="checkbox" name="confirmed" required/> I confirm the business identity and authorize private intake only.</label>
   <button disabled={busy} className="rounded-full border border-cyan-400 bg-cyan-950 px-5 py-2 disabled:opacity-50">Send to SKIPPER</button>
  </form>
  <section id="civil-mode" className="space-y-3">
   <h2 className="text-xl font-semibold">Civil Engineer Mode</h2>
   <p className="text-sm text-slate-300">Create a private futuristic concept district. Build a private waterfront concept with curved roads, a bridge, a river and pond, landscaping and entry metadata. One building uses a compact waterfront site with six similar footprints in total (one occupied and five reserved); multiple buildings form a bounded district. An optional reference guides accent color, not architectural reconstruction. Publication remains a separate step.</p>
   <form onSubmit={submitCivil} className="space-y-4 rounded-xl border border-cyan-800 bg-slate-900/80 p-5">
    <label className="block">District name<input className={field} name="cityName" required maxLength={60} placeholder="Troo Town Entrepreneurial District"/></label>
    <label className="block">Building names, floors and optional width/depth in metres (Name | 1 or 2 | width | depth; default 24 × 20 m)<textarea className={field} name="buildings" rows={6} required maxLength={500} placeholder={"Entrepreneurship Academy | 2 | 30 | 40\nDigital Media Studios | 1\nVirtual Marketplace | 2"}/></label>
    <label className="block">Optional city theme image<input className={field} type="file" name="referenceImage" accept="image/jpeg,image/png,image/webp"/><span className="text-sm text-slate-400">A small thumbnail is saved with the private job and delivered to paired Desktop. Upload only images you are authorized to use; no sensitive imagery.</span></label>
    <label className="block">Glass style<select className={field} name="glass"><option value="clear">Clear see-through glass</option><option value="blue-tinted">Blue-tinted</option><option value="frosted">Frosted</option><option value="reflective">Reflective</option><option value="bronze-tinted">Bronze-tinted</option></select></label>
    <label className="flex items-center gap-2"><input type="checkbox" name="neon" defaultChecked/> Neon piping on windows, doors and exterior</label>
    <label className="flex items-center gap-2"><input type="checkbox" name="civilConfirmed" required/> Authorize one private concept build on paired Desktop (up to eight buildings).</label>
    <button disabled={busy} className="rounded-full border border-cyan-400 bg-cyan-950 px-5 py-2 disabled:opacity-50">Activate Civil Engineer Mode</button>
   </form>
  </section>
  {message&&<p role="status" className="text-cyan-200">{message}</p>}
  <section className="space-y-3"><div className="flex justify-between items-center"><h2 className="text-xl">Production requests</h2><button className="text-cyan-300" onClick={()=>void refresh()}>Refresh</button></div>
  {jobs.length===0?<p className="text-slate-400">No confirmed requests shown.</p>:jobs.map(job=><div key={job.id} className="flex items-center justify-between gap-4 rounded border border-slate-700 p-3"><div><strong>{job.brief.cityName||job.brief.businessName}</strong><p className="text-sm text-slate-300">{job.state==="imported"?(job.brief.kind==="civil-concept"?"Desktop accepted private build":"Intake received by Desktop — no build yet"):job.state==="claimed"?"Desktop receiving":job.state}</p>{job.progress&&<p className="text-sm text-cyan-200">{job.progress.state} · {job.progress.completed} / {job.progress.total} completed buildings</p>}</div>{job.state==="queued"&&<button disabled={busy} onClick={()=>void cancel(job.id)} className="text-cyan-300">Cancel</button>}</div>)}</section>
 </div></main>;
}

