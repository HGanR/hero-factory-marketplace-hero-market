import type { ReactNode } from "react";
import { Bot } from "lucide-react";

export function AgentIdentityCard({name,description,status,avatarUrl,model,children}: {name:string;description?:string|null;status?:string|null;avatarUrl?:string|null;model?:ReactNode;children?:ReactNode}) {
 return <article className="relative mx-auto w-full max-w-md overflow-hidden rounded-3xl border border-cyan-300/60 bg-[radial-gradient(ellipse_at_top,#164e63_0%,#071525_45%,#020617_80%)] p-4 space-y-3 shadow-[0_0_30px_#0891b240,inset_0_0_20px_#22d3ee20]">
 <header className="flex items-start justify-between gap-2 border-b border-cyan-300/30 pb-3"><div className="min-w-0"><p className="text-xs tracking-widest text-cyan-300">HERO FACTORY / AGENT</p><h3 className="break-words text-xl font-semibold text-white">{name.trim() || "Unnamed agent"}</h3></div><span className="shrink-0 rounded-full border border-cyan-300/50 px-2 py-1 text-xs text-cyan-100">{model ? "3D MODEL" : "IDENTITY"}</span></header>
 <div className="relative overflow-hidden rounded-2xl border border-cyan-200/60 bg-[radial-gradient(ellipse_at_center,#155e75_0%,#020617_75%)] shadow-[0_0_25px_#22d3ee40]">{model || <div className="relative grid aspect-[3/4] max-h-80 place-items-center">{avatarUrl ? <img src={avatarUrl} alt={name+" avatar"} className="absolute inset-0 h-full w-full object-contain" /> : <Bot className="h-24 w-24 text-cyan-200/70" />}</div>}</div>
 <div className="rounded-xl border border-cyan-300/25 bg-slate-950/60 p-3"><div className="flex items-center justify-between gap-2"><span className="text-xs tracking-widest text-cyan-200">AGENT IDENTITY</span><span className="text-xs uppercase text-white/80">{status || "draft"}</span></div><p className="mt-2 break-words text-sm text-white/80">{description?.trim() || "No description yet."}</p></div>{children}
 </article>;
}
