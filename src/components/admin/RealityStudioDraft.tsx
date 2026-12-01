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
function SlotPreview({ title, description }: { title: string; description: string }) {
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
    <div className="flex gap-3"><button disabled type="button">Save draft</button><button disabled type="button">Publish</button></div>
    <p className="text-xs">Local preview only. Saving and publishing are not connected.</p>
  </section>;
}
export default function RealityStudioDraft() {
  return <div className="space-y-4">
    <h2 className="text-xl font-semibold">Reality Studio</h2>
    <p>Choose media for each presentation moment. Preview uses the customer-facing cinematic frame.</p>
    <div className="grid gap-4 md:grid-cols-2">{slots.map(([title, description]) => <SlotPreview key={title} title={title} description={description} />)}</div>
  </div>;
}
