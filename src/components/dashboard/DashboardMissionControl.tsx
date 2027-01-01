"use client";

import { Building2, BrainCircuit, Layers, ShieldCheck, ChartNoAxesCombined, Target } from "lucide-react";
import Link from "next/link";
import { HolographicCard, HOLO_TILE_SM } from "./HolographicCard";

export function DashboardMissionControl() {
  return (
    <HolographicCard accent="cyan">
      <div className="p-3">
        <h2 className="text-lg font-semibold text-cyan-100 mb-4 flex items-center gap-2">
          <Target className="w-7 h-7"/> MISSION CONTROL <span className="text-xs font-normal text-slate-300">Quick access to core mission areas</span>
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-3">
          <div className={`${HOLO_TILE_SM} p-4 block hf-mission-tile`}>
            <Building2 className="hf-mission-icon" aria-hidden="true"/>
            <div className="mt-2 flex flex-col gap-2">
              <Link href="/troo-town" className="rounded-lg border border-cyan-400/40 bg-cyan-950/40 px-3 py-2 text-sm font-semibold text-white transition hover:border-cyan-300 hover:bg-cyan-900/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">
                TROO Town
              </Link>
              <Link href="/troo-verse" className="rounded-lg border border-violet-400/40 bg-violet-950/40 px-3 py-2 text-sm font-semibold text-white transition hover:border-violet-300 hover:bg-violet-900/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300">
                TROO-VERSE
              </Link>
            </div>
          </div>
          <Link href="/app/agents" className={`${HOLO_TILE_SM} p-4 block hf-mission-tile`}>
            <BrainCircuit className="hf-mission-icon" aria-hidden="true"/>
            <div className="text-lg font-semibold text-white mt-1">AI Agency</div>
            <div className="text-xs text-cyan-400/80 mt-1">Build with AI</div>
          </Link>
          <Link href="/mission-path" className={`${HOLO_TILE_SM} p-4 block hf-mission-tile`}>
            <Layers className="hf-mission-icon" aria-hidden="true"/>
            <div className="text-lg font-semibold text-white mt-1">Mission Path</div>
            <div className="text-xs text-cyan-400/80 mt-1">Guided Progress</div>
          </Link>
          <Link href="/trust-records?tab=settings" className={`${HOLO_TILE_SM} p-4 block hf-mission-tile`}>
            <ShieldCheck className="hf-mission-icon" aria-hidden="true"/>
            <div className="text-lg font-semibold text-white mt-1">Trust Records</div>
            <div className="text-xs text-cyan-400/80 mt-1">Verify &amp; Secure</div>
          </Link>
          <Link href="/accounting" className={`${HOLO_TILE_SM} p-4 block hf-mission-tile`}>
            <ChartNoAxesCombined className="hf-mission-icon" aria-hidden="true"/>
            <div className="text-lg font-semibold text-white mt-1">Accounting</div>
            <div className="text-xs text-cyan-400/80 mt-1">Manage &amp; Report</div>
          </Link>
        </div>
      </div>
    </HolographicCard>
  );
}
