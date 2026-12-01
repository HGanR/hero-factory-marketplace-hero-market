"use client";

import { useState } from "react";

export type RealityMedia = { kind: "video" | "image"; src: string; poster?: string; title: string };

// Only pass approved catalog media or an administrator's local preview.
export default function RealityCinematicScreen({ media, title, description }: {
  media?: RealityMedia;
  title: string;
  description: string;
}) {
  return <div className="relative w-full overflow-hidden rounded-md bg-black" style={{ aspectRatio: "16 / 9" }}>
    {media ? <MediaContent key={media.kind + ":" + media.src} media={media} title={title} description={description} /> :
      <Fallback title={title} description={description} />}
  </div>;
}

function Fallback({ title, description }: { title: string; description: string }) {
  return <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-3 text-center text-cyan-100">
    <span className="text-xs uppercase tracking-widest text-cyan-400">Reality showcase</span>
    <span className="font-semibold">{title}</span>
    <span className="text-xs">{description}</span>
  </div>;
}

function MediaContent({ media, title, description }: { media: RealityMedia; title: string; description: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <Fallback title={title} description={description} />;
  return media.kind === "video" ?
    <video className="absolute inset-0 h-full w-full object-contain" src={media.src}
      poster={media.poster} aria-label={media.title} muted playsInline controls preload="metadata"
      onError={() => setFailed(true)} /> :
    <img className="absolute inset-0 h-full w-full object-contain" src={media.src}
      alt={media.title} onError={() => setFailed(true)} />;
}
