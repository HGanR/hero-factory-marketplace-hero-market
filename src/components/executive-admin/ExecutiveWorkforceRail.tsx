"use client";

import { useState } from "react";
import type { NetworkNode } from "@/lib/executive-agent/workforce/workforce-network-view";

type CardProps = {
  agent: NetworkNode;
  selected: boolean;
  hasPortrait: boolean;
  onSelect: () => void;
};

function WorkforceEmployeeCard({ agent, selected, hasPortrait, onSelect }: CardProps) {
  const [portraitFailed, setPortraitFailed] = useState(false);
  const owned = agent.source === "registry" ? agent.agent : null;
  const initials = agent.name.trim().split(/\s+/).slice(0, 2).map(part => part.charAt(0)).join("").toUpperCase() || "AI";
  const statusTone = agent.source === "desk" && agent.status === "online"
    ? "text-emerald-200 border-emerald-300/30 bg-emerald-400/10"
    : agent.source === "desk" && agent.status === "degraded"
      ? "text-amber-200 border-amber-300/30 bg-amber-400/10"
      : "text-violet-100 border-violet-300/20 bg-violet-400/10";

  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={`flex min-h-[65px] min-w-0 flex-1 items-center gap-2 rounded-lg border px-2 py-2 text-left shadow-[inset_0_0_16px_#a78bfa12] transition-colors hover:border-cyan-200 hover:bg-[#213352] focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 ${selected ? "border-cyan-200 bg-[#28345d] shadow-[0_0_16px_#67e8f955]" : "border-violet-300/35 bg-gradient-to-br from-[#30254e]/95 to-[#142943]/95"}`}
    >
      {owned && hasPortrait && !portraitFailed ? (
        <img src={`/api/admin/executive-agent/workforce/portrait?agentId=${encodeURIComponent(owned.id)}`} alt="" loading="lazy" decoding="async" onError={() => setPortraitFailed(true)} className="h-10 w-10 shrink-0 rounded-lg border border-cyan-300/45 object-cover" />
      ) : (
        <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-violet-300/30 bg-[#13152d] text-xs font-semibold text-cyan-100">{initials}</span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block break-words text-xs font-semibold leading-tight text-white">{agent.name}</span>
        <span className="mt-1 block break-words text-[9px] leading-tight text-cyan-100/75">
          {agent.source === "desk" ? agent.domain : agent.agent.runtimeType || "AI agent"}
        </span>
        <span className={`mt-1 inline-flex max-w-full items-center gap-1 rounded border px-1.5 py-0.5 text-[9px] leading-tight ${statusTone}`}>
          <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
          <span className="break-words">{agent.source === "desk" ? "Desk" : "Registry"} · {agent.status || "unknown"}</span>
        </span>
      </span>
    </button>
  );
}

export function ExecutiveWorkforceRail({ side, agents, portraitIds, selectedAgentId, onSelect }: {
  side: "left" | "right";
  agents: readonly NetworkNode[];
  portraitIds: ReadonlySet<string>;
  selectedAgentId: string | null;
  onSelect: (key: string) => void;
}) {
  const connection = (
    <span aria-hidden className="relative hidden h-px w-5 shrink-0 bg-gradient-to-r from-violet-400 to-cyan-300 shadow-[0_0_8px_#67e8f9] lg:block xl:w-8">
      <span className="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-cyan-100 shadow-[0_0_8px_#22d3ee]" />
    </span>
  );
  return (
    <section aria-label={side === "left" ? "Workforce first group" : "Workforce second group"} className={`min-w-0 lg:self-center ${side === "left" ? "lg:order-first" : "lg:order-last"}`}>
      <div className="grid max-h-72 gap-2 overflow-y-auto overscroll-contain px-1 py-2 [scrollbar-color:#6473aa_transparent] sm:grid-cols-2 lg:max-h-[clamp(330px,45dvh,540px)] lg:grid-cols-1 lg:py-3" role="group" aria-label="Scroll employee cards">
        {agents.map(agent => (
          <div key={agent.key} className="flex min-w-0 items-center">
            {side === "right" ? connection : null}
            <WorkforceEmployeeCard agent={agent} selected={selectedAgentId === agent.key} hasPortrait={agent.source === "registry" && portraitIds.has(agent.agent.id)} onSelect={() => onSelect(agent.key)} />
            {side === "left" ? connection : null}
          </div>
        ))}
      </div>
    </section>
  );
}
