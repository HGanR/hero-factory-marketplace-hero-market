"use client";
import { useState, useEffect } from "react";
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
type Preview = { kind: "video" | "image"; src: string; title: string };
function SlotPreview({ title, description, enabled, onEnabled }: { title: string; description: string; enabled: boolean; onEnabled: (v: boolean) => void }) {
  const [file, setFile] = useState<File>();
  const [media, setMedia] = useState<Preview>();
  useEffect(() => {
    if (!file) { setMedia(undefined); return; }
    const src = URL.createObjectURL(file);
    setMedia({ kind: file.type.startsWith("video/") ? "video" : "image", src, title: file.name });
    return () => URL.revokeObjectURL(src);
  }, [file]);
  return <section className="space-y-3 rounded-lg border p-4">
    <h3 className="font-semibold">{title}</h3>
    <p className="text-sm">{description}</p>
    <RealityCinematicScreen media={media} title={title} description={description} />
    <label className="block text-sm">Choose local preview
      <input className="block w-full" type="file" accept="video/mp4,video/webm,image/png,image/jpeg,image/webp" onChange={e => {
        const next = e.currentTarget.files?.[0];
        if (next && !["video/mp4","video/webm","image/png","image/jpeg","image/webp"].includes(next.type)) { setFile(undefined); return; }
        setFile(next);
      }} />
    </label>
    <button type="button" onClick={() => setFile(undefined)}>Clear preview</button>
    <label><input type="checkbox" checked={enabled} onChange={e => onEnabled(e.target.checked)} /> Enable slot</label>
    <p className="text-xs">Media preview is local only; media files are not saved yet.</p>
  </section>;
}
export default function RealityStudioDraft() {
  const [enabled, setEnabled] = useState<Record<string, boolean>>({});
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
      setReady(true); setStatus("Draft ready. Media remains local only.");
    }).catch(() => { if(active) setStatus("Draft unavailable. Check administrator access and database migration."); });
    return () => { active = false; };
  }, []);
  async function save() {
    setBusy(true);
    try {
      const r = await fetch("/api/admin/reality-studio/draft", {method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({slots:slots.map(([slot])=>({slot,enabled:enabled[slot] ?? true,media:null}))})});
      if (!r.ok) throw new Error("Save failed");
      setStatus("Slot settings saved. Media files are not saved.");
    } catch { setStatus("Save failed. No successful save confirmed."); } finally { setBusy(false); }
  }
  return <div className="space-y-4">
    <h2 className="text-xl font-semibold">Reality Studio</h2>
    <p>Choose media for each presentation moment. Preview uses the customer-facing cinematic frame.</p>
    <div className="flex gap-3"><button type="button" disabled={!ready || busy} onClick={save}>Save draft settings</button><button type="button" disabled>Publish</button></div><p role="status">{status}</p>
    <div className="grid gap-4 md:grid-cols-2">{slots.map(([title, description]) => <SlotPreview key={title} title={title} description={description} enabled={enabled[title] ?? true} onEnabled={v=>setEnabled(prev=>({...prev,[title]:v}))} />)}</div>
  </div>;
}
