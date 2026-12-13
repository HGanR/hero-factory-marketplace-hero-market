"use client";

import Link from "next/link";
import { Sparkles, Compass, Search, Landmark, Building2 } from "lucide-react";
import { HolographicCard } from "./HolographicCard";
import { useUserMissionPathProgress } from "@/hooks/useUserMissionPathProgress";

const FALLBACK = {
  label: "Open AI Agency",
  href: "/app/agents",
  description: "Create and manage AI agents.",
};

/**
 * Suggested next action follows the server-backed Mission Path (not a hardcoded first step).
 */
export function DashboardAIGuide() {
  const { data, isLoading, isError } = useUserMissionPathProgress();

  if (isLoading) {
    return (
      <HolographicCard accent="cyan">
        <div className="p-6 animate-pulse">
          <div className="h-5 w-32 bg-white/10 rounded mb-2" />
          <div className="h-4 w-full max-w-xs bg-white/5 rounded" />
        </div>
      </HolographicCard>
    );
  }

  if (isError) {
    return (
      <HolographicCard accent="cyan">
        <div className="p-6">
          <h2 className="text-lg font-semibold text-cyan-100 mb-2 flex items-center gap-2">
            <Sparkles className="w-6 h-6"/>
            AI GUIDE
          </h2>
          <p className="text-sm text-slate-400 mb-0">Sign in to load your next recommended step.</p>
        </div>
      </HolographicCard>
    );
  }

  const allDone = data?.allComplete;
  const cta = data?.continue;
  const label = cta?.label ?? FALLBACK.label;
  const href = cta?.href ?? FALLBACK.href;
  const description = allDone
    ? "Mission Path complete. Explore agents, campaigns, and the Client Hub anytime."
    : cta
      ? `Next step: ${data?.steps.find((s) => s.id === cta.stepId)?.title ?? label}`
      : FALLBACK.description;

  return (
    <HolographicCard accent="cyan">
      <div className="p-6">
        <h2 className="text-lg font-semibold text-cyan-100 mb-2 flex items-center gap-2">
          <Sparkles className="w-6 h-6"/>
          AI GUIDE
        </h2>
        <p className="text-xs text-cyan-100">Your intelligent assistant</p><img className="hf-globe" src="/dashboard/holographic-globe.svg" alt="" />
        <p className="text-sm text-slate-400 mb-4">{description}</p>
        <div className="hf-guide-links"><Link href={href}><Compass size={16}/>Continue My Mission</Link><a href="#dashboard-tools"><Search size={16}/>Find a Tool</a><Link href="/financial-readiness"><Landmark size={16}/>Get Financial Ready</Link><Link href="/troo-town"><Building2 size={16}/>Explore Troo Town</Link></div>
      </div>
    </HolographicCard>
  );
}
