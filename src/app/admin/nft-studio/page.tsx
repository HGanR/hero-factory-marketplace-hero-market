"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
export default function NftStudio() {
  const [state,setState]=useState<"loading"|"ready"|"denied">("loading");
  useEffect(()=>{
    let active=true;
    fetch("/api/admin/check",{cache:"no-store",credentials:"same-origin"}).then(async r=>{
      const data=await r.json();
      if(active)setState(r.ok&&data.isAdmin===true?"ready":"denied");
    }).catch(()=>{if(active)setState("denied");});
    const logout=()=>setState("denied");
    window.addEventListener("admin-logout",logout);
    return ()=>{active=false;window.removeEventListener("admin-logout",logout);};
  },[]);
  return <main className="p-4 text-slate-100">
    <h1 className="text-2xl font-bold text-cyan-300">NFT Studio</h1>
    <p className="my-2 text-sm text-slate-400">Holo Mint Forge · Design and export sandbox. No live minting or deployment.</p>
    {state==="loading"?<p>Checking administrator session…</p>:state==="denied"?<Link href="/admin">Administrator sign-in required. Return to Admin Panel.</Link>:<iframe title="Holo Mint Forge" src="/api/admin/nft-studio/editor" sandbox="allow-scripts allow-downloads" referrerPolicy="no-referrer" className="w-full rounded-lg border border-cyan-900" style={{height:"calc(100dvh - 155px)",minHeight:640}}/>}
  </main>;
}
