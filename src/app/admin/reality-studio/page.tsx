"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import RealityStudioDraft from "@/components/admin/RealityStudioDraft";
export default function RealityStudioPage() {
  const [allowed,setAllowed] = useState<boolean|null>(null);
  useEffect(()=>{
    let active=true;
    fetch("/api/admin/check",{credentials:"same-origin",cache:"no-store"}).then(r=>{if(active)setAllowed(r.ok)}).catch(()=>{if(active)setAllowed(false)});
    return ()=>{active=false};
  },[]);
  return <main className="mx-auto max-w-6xl p-6 text-white">
    {allowed===null ? <p>Checking administrator access…</p> : allowed ? <RealityStudioDraft/> : <p>Administrator access required. <Link href="/admin">Return to admin login</Link></p>}
  </main>;
}
