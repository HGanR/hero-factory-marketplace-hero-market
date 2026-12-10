"use client";
import {useEffect,useRef,useState} from "react";
export function SkipperVaultControl({onLock}:{onLock:()=>void}){
  const password=useRef<HTMLInputElement>(null);
  const [until,setUntil]=useState(0);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [now,setNow]=useState(0);
  const active=until>now;
  async function lock(){
    setUntil(0);onLock();
    if(password.current)password.current.value="";
    try{
      const r=await fetch("/api/admin/skipper/privacy-vault/session",{method:"DELETE",credentials:"include",cache:"no-store",keepalive:true});
      if(!r.ok)setError("Local view locked; server revocation not confirmed.");
    }catch{setError("Local view locked; server revocation not confirmed.");}
  }
  useEffect(()=>{
    const tick=()=>setNow(Date.now());
    tick();const timer=window.setInterval(tick,1000);
    return ()=>window.clearInterval(timer);
  },[]);
  useEffect(()=>{
    if(!until)return;
    const hide=()=>{if(document.hidden)void lock();};
    const leave=()=>{void lock();};
    const timer=window.setTimeout(()=>void lock(),Math.max(0,until-Date.now()));
    document.addEventListener("visibilitychange",hide);window.addEventListener("pagehide",leave);
    return ()=>{clearTimeout(timer);document.removeEventListener("visibilitychange",hide);window.removeEventListener("pagehide",leave);};
  },[until]);
  return <section className="my-3 rounded-xl border border-cyan-500/40 bg-slate-950 p-3 text-cyan-100">
    <div className="flex flex-wrap items-center justify-between gap-2"><strong>SKIPPER Privacy Vault</strong><span>{active?"Session issued · server checks apply":"Locked"}</span></div>
    {active?<div className="mt-2 flex items-center gap-3"><span>Maximum remaining: {Math.max(0,Math.ceil((until-now)/1000))}s</span><button type="button" onClick={()=>void lock()} className="rounded border border-cyan-500 px-3 py-1">Lock vault</button></div>:
    <form className="mt-2 flex flex-wrap gap-2" onSubmit={async e=>{
      e.preventDefault();if(busy)return;setBusy(true);setError("");
      const value=password.current?.value??"";if(password.current)password.current.value="";
      try{
        const r=await fetch("/api/admin/skipper/privacy-vault/session",{method:"POST",credentials:"include",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({password:value})});
        if(!r.ok){setError(r.status===429?"Too many unlock attempts. Try later.":"Vault unlock failed.");return;}
        const t=Date.now();setNow(t);setUntil(t+900000);
      }catch{setError("Vault unavailable.");}finally{setBusy(false);}
    }}>
      <input ref={password} type="password" autoComplete="current-password" required maxLength={1024} aria-label="Administrator password" placeholder="Administrator password" className="rounded border border-cyan-800 bg-slate-900 px-3 py-1"/>
      <button disabled={busy} type="submit" className="rounded border border-cyan-500 px-3 py-1">{busy?"Verifying…":"Unlock vault"}</button>
    </form>}
    {error&&<p role="alert" className="mt-2 text-amber-300">{error}</p>}
  </section>;
}
