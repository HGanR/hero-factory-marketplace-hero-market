"use client";
import { useState, useEffect } from "react";
import { realityYoutubeId, realityYoutubeEmbed } from "@/lib/npc/reality-youtube";
import RealityCinematicScreen from "../landing/RealityCinematicScreen";
const slots = [
  ["Welcome", "Introduce the platform to new visitors."],
  ["TROO-TOWN", "Show virtual offices and storefronts."],
  ["AI Agency", "Demonstrate AI agents assisting businesses."],
  ["SMART TRUST", "Demonstrate trust organization tools."],
  ["NFT Studio", "Show digital artwork and credential examples."],
  ["Digital credentials", "Explain verified professional credentials."],
  ["Membership", "Explain confirmed membership benefits."],
  ["Idle", "General promotional content between conversations."]
] as const;
function SlotPreview({title,description,enabled,onEnabled,url,onUrl}: {title:string;description:string;enabled:boolean;onEnabled:(v:boolean)=>void;url:string;onUrl:(v:string)=>void}) {
  const [preview,setPreview]=useState<string|null>(null);
  const [trigger,setTrigger]=useState(false);
  const id=realityYoutubeId(url);
  return <section className="space-y-3 rounded-lg border p-4">
    <h3 className="font-semibold">{title}</h3><p className="text-sm">{description}</p>
    {preview ? <div className="aspect-video w-full bg-black"><iframe key={preview} className="h-full w-full" src={realityYoutubeEmbed(preview) ?? undefined} title={title} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen /></div> : <RealityCinematicScreen title={title} description={description}/>}
    <label className="block text-sm">YouTube video URL<input className="block w-full rounded border bg-slate-900 p-2" value={url} onChange={e=>{onUrl(e.target.value);setPreview(null);setTrigger(false)}} placeholder="https://www.youtube.com/watch?v=..." /></label>
    {url && !id && <p role="alert">Enter a valid YouTube video link.</p>}
    <button type="button" disabled={!id} onClick={()=>{setTrigger(false);setPreview(id)}}>Preview video</button>{" "}
    <button type="button" disabled={!id || !enabled} onClick={()=>{setTrigger(true);setPreview(id)}}>Test Trigger</button>{" "}
    <button type="button" onClick={()=>{onUrl("");setPreview(null);setTrigger(false)}}>Clear video</button>
    {trigger && <p role="status">Simulated presentation: {title}. This tests the assigned video, not live conversation detection.</p>}
    <label className="block"><input type="checkbox" checked={enabled} onChange={e=>onEnabled(e.target.checked)}/> Enable slot</label>
    <p className="text-xs">Use public or unlisted videos with embedding enabled.</p>
  </section>;
}
export default function RealityStudioDraft() {
  const [enabled, setEnabled] = useState<Record<string, boolean>>({});
  const [urls,setUrls]=useState<Record<string,string>>({});
  const [history,setHistory]=useState<{id:string;created_at:string;created_by:string}[]>([]);
  const [published,setPublished]=useState<string|null>(null);
  const [draft,setDraft]=useState<string|null>(null);
  const [historyReady,setHistoryReady]=useState(false);
  async function refreshHistory(){
    const r=await fetch("/api/admin/reality-studio/publish",{cache:"no-store",credentials:"same-origin"});
    if(!r.ok)throw new Error("History unavailable");
    const data=await r.json();
    setHistory(data.revisions ?? []);setPublished(data.state?.published_revision_id ?? null);setDraft(data.state?.draft_revision_id ?? null);setHistoryReady(true);
  }
  useEffect(()=>{refreshHistory().catch(()=>setHistoryReady(false));},[]);
  async function publish(action:"publish"|"restore",revisionId:string){
    if(!window.confirm(action==="publish"?"Publish the saved draft for visitors?":"Restore this saved revision for visitors?"))return;
    setBusy(true);
    try{
      const r=await fetch("/api/admin/reality-studio/publish",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,revisionId,expectedPublished:published})});
      const data=await r.json();
      if(!r.ok)throw new Error(data.error || "Publication failed");
      setPublished(data.publishedRevisionId);setStatus("Published configuration updated.");
      await refreshHistory().catch(()=>setHistoryReady(false));
    }catch(e){setStatus(e instanceof Error?e.message:"Publication failed");}finally{setBusy(false);}
  }
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Loading draft…");
  useEffect(() => {
    let active = true;
    fetch("/api/admin/reality-studio/draft", {cache:"no-store", credentials:"same-origin"}).then(async r => {
      if (!r.ok) throw new Error("Draft unavailable");
      const data = await r.json();
      const raw = data.draft?.configuration;
      const entries = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (!active) return;
      if (Array.isArray(entries)) setEnabled(Object.fromEntries(entries.map((x: {slot:string; enabled:boolean}) => [x.slot,x.enabled])));
      if (Array.isArray(entries)) setUrls(Object.fromEntries(entries.map((x: {slot:string;media?:{url?:string}})=>[x.slot,x.media?.url ?? ""])));
      setReady(true); setStatus("Draft ready.");
    }).catch(() => { if(active) setStatus("Draft unavailable. Check administrator access and database migration."); });
    return () => { active = false; };
  }, []);
  async function save() {
    setBusy(true);
    try {
      const r = await fetch("/api/admin/reality-studio/draft", {method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({slots:slots.map(([slot])=>({slot,enabled:enabled[slot] ?? true,media:urls[slot]?.trim() ? {url:urls[slot]} : null}))})});
      if (!r.ok) throw new Error("Save failed");
      setStatus("Video assignments saved as draft.");
      await refreshHistory().catch(()=>setHistoryReady(false));
    } catch { setStatus("Save failed. No successful save confirmed."); } finally { setBusy(false); }
  }
  return <div className="space-y-4">
    <h2 className="text-xl font-semibold">Reality Studio</h2>
    <p>Choose media for each presentation moment. Preview uses the customer-facing cinematic frame.</p>
    <div className="flex gap-3"><button type="button" disabled={!ready || busy || Object.values(urls).some(u=>!!u.trim() && !realityYoutubeId(u))} onClick={save}>Save draft settings</button><button type="button" disabled={!historyReady || busy || !draft || draft===published} onClick={()=>draft && publish("publish",draft)}>Publish saved draft</button></div><p role="status">{status}</p>
    <details><summary>Saved revision history</summary>{history.map(revision=><div key={revision.id} className="flex gap-3 items-center"><span>{revision.created_at} — {revision.created_by}{revision.id===published?" (Published)":""}</span><button type="button" disabled={!historyReady || busy || revision.id===published} onClick={()=>publish("restore",revision.id)}>Restore</button></div>)}</details>
    <div className="grid gap-4 md:grid-cols-2">{slots.map(([title, description]) => <SlotPreview key={title} title={title} description={description} enabled={enabled[title] ?? true} onEnabled={v=>setEnabled(prev=>({...prev,[title]:v}))} url={urls[title] ?? ""} onUrl={v=>setUrls(prev=>({...prev,[title]:v}))} />)}</div>
  </div>;
}
