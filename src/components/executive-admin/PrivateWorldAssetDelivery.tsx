"use client";
import { useState, useRef } from "react";
type Recipient = { id: number; username: string; email?: string };
export default function PrivateWorldAssetDelivery({recipients,onDelivered}:{recipients:Recipient[];onDelivered?:()=>Promise<void>}) {
  const [recipient,setRecipient]=useState("");
  const [name,setName]=useState("");
  const [file,setFile]=useState<File|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const fileInput=useRef<HTMLInputElement>(null);
  async function deliver(e:React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if(busy || !file || !recipient || !name.trim()) return;
    if(file.size>4*1024*1024 || !file.name.toLowerCase().endsWith(".glb")) {setMessage("Choose a GLB file up to 4 MB.");return;}
    setBusy(true);setMessage("");
    try {
      const form=new FormData();
      form.set("recipientId",recipient);form.set("name",name.trim());form.set("file",file);
      const response=await fetch("/api/admin/executive-agent/inbox/world-asset",{method:"POST",credentials:"same-origin",body:form});
      const result=await response.json();
      if(!response.ok || !result.ok) throw new Error(result.error || "Delivery failed");
      setMessage("Building delivered to the member's asset library and Executive Inbox.");
      setFile(null);setName("");if(fileInput.current) fileInput.current.value="";
      if(onDelivered) void onDelivered().catch(()=>{});
    } catch(e) {setMessage(e instanceof Error?e.message:"Delivery failed");}
    finally {setBusy(false);}
  }
  return <form onSubmit={deliver} className="space-y-3 rounded-xl border border-slate-700 p-4">
    <h3 className="font-semibold text-cyan-400">Deliver 3D Asset</h3>
    <p className="text-sm">Private delivery to an approved member. No TROO purchase required.</p>
    <label className="block text-sm">Recipient<select required disabled={busy} value={recipient} onChange={e=>setRecipient(e.target.value)} className="block w-full rounded border bg-slate-900 p-2"><option value="">Select member</option>{recipients.map(r=><option key={r.id} value={r.id}>{r.username}{r.email?" — "+r.email:""}</option>)}</select></label>
    <label className="block text-sm">Building name<input required disabled={busy} maxLength={120} value={name} onChange={e=>setName(e.target.value)} className="block w-full rounded border bg-slate-900 p-2"/></label>
    <label className="block text-sm">GLB model (4 MB maximum)<input ref={fileInput} required disabled={busy} type="file" accept=".glb,model/gltf-binary" onChange={e=>setFile(e.target.files?.[0]??null)} className="block w-full"/></label>
    <button type="submit" disabled={busy||!file||!recipient||!name.trim()} className="rounded bg-cyan-700 px-4 py-2 text-white disabled:opacity-50">{busy?"Delivering…":"Deliver to Member"}</button>
    <p role="status" aria-live="polite" className="text-sm">{message}</p>
  </form>;
}
