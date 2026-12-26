"use client";

import { useEffect, useId, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { EXECUTIVE_SUBJECTS } from "@/lib/executive-agent/executive-subject-nav";
import type { AgentIntelligenceRecord } from "@/lib/executive-agent/agent-intelligence-bus";
import { buildWorkforceNetworkView } from "@/lib/executive-agent/workforce/workforce-network-view";
import type { ExecutiveWorkforceIntelligence } from "@/lib/executive-agent/workforce/workforce-intelligence-reader";
import { Mic, Network, RefreshCw } from "lucide-react";
import { splitWorkforceRails } from "@/lib/executive-agent/workforce/workforce-display-command";
import { ExecutiveWorkforceRail } from "./ExecutiveWorkforceRail";
import { EXECUTIVE_COMMAND_PROMPTS } from "@/lib/executive-agent/executive-command-prompts";
import { EXECUTIVE_PRIMARY_MODULES, EXECUTIVE_SECONDARY_MODULES, EXECUTIVE_DESK_EXTRA_PROMPTS, type SkipperVoicePresence } from "@/lib/executive-agent/executive-command-layout";
import type { ExecutiveSubjectId } from "@/lib/executive-agent/executive-subject-nav";
import { ExecutiveEdgeDrawer } from "./ExecutiveEdgeDrawer";
import type { ExecutiveOrbCanvasProps } from "./ExecutiveOrbCanvas";
import { ExecutiveDynamicHudDisplay } from "./ExecutiveDynamicHudDisplay";
import { ExecutiveAtmosphereCanvas } from "./ExecutiveAtmosphereCanvas";
import { ExecutiveOperationalPulse } from "./ExecutiveOperationalPulse";
import type { ExecutiveCommandPromptId } from "@/lib/executive-agent/executive-command-prompts";
import type { ExecutiveCinematicPresenceState } from "@/lib/executive-agent/executive-cinematic-presence";

type OrbMode = ExecutiveOrbCanvasProps["mode"];

type Props = {
  activePromptId: ExecutiveCommandPromptId | null;
  agentIntelligence?: readonly AgentIntelligenceRecord[];
  workforceOpen: boolean;
  onWorkforceOpenChange: (open: boolean) => void;
  onSelectPrompt?: (id: ExecutiveCommandPromptId) => void;
  hudSummary: string | null;
  hudContent: ReactNode;
  hudControls?: ReactNode;
  activeSubjectId?: ExecutiveSubjectId;
  voicePresence?: SkipperVoicePresence;
  hudRevealSignal?: number;
  orbIntensity: number;
  orbMode: OrbMode;
  activeAgentCount: number;
  dashboardModeLabel: string;
  operationalState?: string;
  orbStandbyLabel: string;
  ambientPulse?: boolean;
  voicePendingAnalytics?: boolean;
  voicePendingOperational?: { intent: string } | null;
  selfHostedFallbackBanner?: ReactNode;
  voiceSttBusy: boolean;
  voiceListening: boolean;
  voiceBusy: boolean;
  onMicClick: () => void;
  cinematic?: ExecutiveCinematicPresenceState;
};

export function ExecutiveSkipperCommandStage({
  activePromptId,
  agentIntelligence = [],
  workforceOpen: networkOpen,
  onWorkforceOpenChange,
  onSelectPrompt,
  hudSummary,
  hudContent,
  hudControls,
  activeSubjectId = "command_center",
  voicePresence = "idle",
  hudRevealSignal = 0,
  orbIntensity,
  orbStandbyLabel,
  ambientPulse,
  voicePendingAnalytics,
  voicePendingOperational,
  selfHostedFallbackBanner,
  voiceSttBusy,
  voiceListening,
  voiceBusy,
  onMicClick,
  cinematic,
}: Props) {
  const [selectionReveal, setSelectionReveal] = useState(0);
  const materialized = voicePresence !== "idle";
  const presenceLabel = { idle: "Standby", listening: "Listening", processing: "Processing", speaking: "Responding" }[voicePresence];
  const moduleButton = (id: ExecutiveCommandPromptId) => { const prompt = EXECUTIVE_COMMAND_PROMPTS.find(p => p.id === id); return prompt ? <button key={id} type="button" onClick={() => { setSelectedAgentId(null); onSelectPrompt?.(id); }} aria-pressed={activePromptId === id} className={`block w-full rounded-lg border px-3 py-2 text-left text-sm transition-all hover:border-cyan-300 hover:shadow-[0_0_16px_#67e8f955] ${activePromptId === id ? "border-cyan-200 bg-gradient-to-r from-violet-500/45 to-cyan-500/25 text-white shadow-[0_0_14px_#8b5cf655]" : "border-violet-300/20 bg-violet-300/5 text-slate-200"}`}>{prompt.label}</button> : null; };
  const workforceRegionId = useId();
  const [network, setNetwork] = useState<ExecutiveWorkforceIntelligence | null>(null);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [networkError, setNetworkError] = useState("");
  const [networkRevision, setNetworkRevision] = useState(0);
  useEffect(() => {
    if (!networkOpen) {
      setNetwork(null);
      setNetworkError("");
      setSelectedAgentId(null);
      return;
    }
    const controller = new AbortController();
    setNetwork(null);
    setNetworkError("");
    setSelectedAgentId(null);
    fetch("/api/admin/executive-agent/workforce", {credentials:"same-origin",cache:"no-store",signal:controller.signal})
      .then(async response => {
        if (!response.ok) throw new Error(response.status === 401 ? "Owner registry requires an authenticated admin session." : "Owned workforce lookup unavailable.");
        const result: ExecutiveWorkforceIntelligence = await response.json();
        if (result.readOnly !== true || result.accessScope !== "authenticated-owner" || result.workforce?.accessScope !== "owner-only" || !Array.isArray(result.workforce?.agents) || !Array.isArray(result.workforce?.visualAssets)) throw new Error("Owned workforce response unavailable.");
        if (!controller.signal.aborted) setNetwork(result);
      }).catch((error: unknown) => { if (!controller.signal.aborted) setNetworkError(error instanceof Error && error.message.startsWith("Owner registry") ? error.message : "Owned workforce lookup unavailable."); });
    return () => controller.abort();
  }, [networkOpen, networkRevision]);
  const workforce = buildWorkforceNetworkView(EXECUTIVE_SUBJECTS.flatMap(subject => subject.agentSlots), agentIntelligence, network?.workforce.agents ?? null);
  const [leftAgents, rightAgents] = splitWorkforceRails(workforce);
  const portraitIds = new Set(network?.workforce.visualAssets.filter(asset => asset.profile.status === "available").map(asset => asset.agentId) ?? []);
  const employeeCount = workforce.filter(agent => agent.source === "registry").length;
  const deskCount = workforce.length - employeeCount;
  useEffect(() => setSelectedAgentId(null), [activePromptId]);
  const selectAgent = (key: string) => { setSelectedAgentId(key); setSelectionReveal(n => n + 1); };
  const selectedAgent = workforce.find(agent => agent.key === selectedAgentId);
  const displayIntensity = cinematic?.cinematicOrbIntensity ?? orbIntensity;
  const focusStyle = (cinematic?.commandFocusCssVars ?? {}) as CSSProperties;
  const orbVars = cinematic?.orbCssVars ?? {};
  const atmosphere = cinematic?.atmosphere;
  const atmosphereVars = cinematic?.atmosphereCssVars ?? {};

  const micStatusLabel = voiceSttBusy ? "Listening…" : voiceListening ? "Live mic" : "Speak";

  return (
    <ExecutiveAtmosphereCanvas
      className="space-y-2 bg-gradient-to-br from-[#211437] via-[#100e29] to-[#071e33] p-2 sm:p-3"
      config={
        atmosphere ?? {
          gridOpacity: 0,
          sweepDurationSec: 12,
          scanLineOpacity: 0,
          parallaxOffset: 0.14,
          motionEnabled: true,
        }
      }
      cssVars={atmosphereVars}
    >
      <div style={focusStyle} className="space-y-3 transition-[opacity,transform] duration-500">
        <div
          className="flex flex-col items-center gap-1 transition-opacity duration-500"
          style={{ opacity: cinematic?.commandFocus.active ? 0.92 : 1 }}
        >
          <div className="flex flex-wrap items-center justify-center gap-3">
            <h2 className="text-base font-semibold uppercase tracking-[0.48em] text-white md:text-lg">Skipper</h2>
          </div>
          <p className="text-center text-[10px] uppercase tracking-[0.34em] text-[#00A3FF]/70">
            Neural core · {presenceLabel}
            {cinematic ? ` · ${cinematic.choreographyMode.replace(/_/g, " ")}` : ""}
          </p>
          <button type="button" aria-pressed={networkOpen} aria-controls={workforceRegionId} onClick={() => onWorkforceOpenChange(!networkOpen)} className={`mt-1 inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200 ${networkOpen ? "border-cyan-200 bg-gradient-to-r from-violet-500/40 to-cyan-500/25 text-white shadow-[0_0_18px_#67e8f944]" : "border-violet-300/40 bg-violet-500/10 text-cyan-100 hover:border-cyan-300 hover:bg-violet-500/25"}`}>
            <Network aria-hidden className="h-4 w-4" />
            {networkOpen ? "Hide Workforce" : "Show Workforce"}
          </button>
        </div>

        <div className="relative isolate overflow-hidden rounded-2xl border border-violet-300/20 bg-[#0d1024]/40">
          <div className={`relative mx-auto flex w-full min-w-0 flex-col gap-1 px-10 sm:px-12 transition-[max-width] duration-500 motion-reduce:transition-none ${networkOpen ? "max-w-[1520px]" : "max-w-[1100px]"}`}>
            <div
              className="pointer-events-none absolute -inset-2 rounded-[1.75rem] border opacity-70 transition-[border-color,box-shadow] duration-500 lg:-inset-3"
              style={{
                borderColor: `rgba(${cinematic?.profile.glowRgb ?? "0,163,255"}, ${0.12 + (cinematic?.profile.glowIntensity ?? 0.22) * 0.35})`,
                boxShadow: `0 0 calc(16px + var(--cmd-focus-orb-glow, 0.28) * 32px) rgba(${cinematic?.profile.glowRgb ?? "0,163,255"}, calc(var(--cmd-focus-orb-glow, 0.28) * 0.32))`,
              }}
            />
            {networkOpen && (
              <div role="status" className="relative z-10 flex flex-wrap items-center justify-center gap-2 px-2 pt-2 text-xs text-cyan-100" aria-live="polite">
                <span className="font-semibold">AI Workforce Network</span>
                <span className="text-slate-300">{deskCount} configured desks · {networkError ? "Employee registry unavailable" : !network ? "Loading authorized employees…" : `${employeeCount} registered employees`}</span>
                {networkError && <span className="text-amber-200">{networkError}</span>}
                <button type="button" onClick={() => setNetworkRevision(n => n + 1)} disabled={!network && !networkError} className="inline-flex items-center gap-1 rounded border border-violet-300/40 px-2 py-1 text-[10px] text-cyan-100 hover:border-cyan-200 disabled:opacity-40"><RefreshCw className="h-3 w-3" aria-hidden />{networkError ? "Retry registry" : "Refresh"}</button>
              </div>
            )}
            <div id={workforceRegionId} className={networkOpen ? "grid min-w-0 items-center gap-2 lg:grid-cols-[minmax(0,1fr)_minmax(220px,1.45fr)_minmax(0,1fr)] lg:gap-0" : "min-w-0"}>
              <div className="relative flex h-[clamp(330px,45dvh,540px)] min-w-0 w-full overflow-hidden rounded-xl border border-cyan-300/20 bg-[#090d20]/80 shadow-[0_0_48px_#8b5cf626]">
              {selfHostedFallbackBanner}
              <div className="relative h-full w-full">
                <div aria-hidden className="absolute inset-0 flex items-center justify-center overflow-hidden bg-[radial-gradient(ellipse_at_center,#29205a_0%,#121b38_55%,#080d22_85%)]">
                  {networkOpen && <div className="absolute inset-x-0 top-1/2 hidden h-px bg-gradient-to-r from-cyan-300/70 via-violet-300/20 to-cyan-300/70 shadow-[0_0_16px_#67e8f9] lg:block" />}
                  <div className={`absolute bottom-[9%] h-[13%] ${networkOpen ? "w-[92%]" : "w-[78%]"} rounded-[50%] border-2 border-cyan-300 shadow-[0_0_24px_#00e5ff,inset_0_0_22px_#8b5cf6]`}/>
                  <div className={`relative aspect-square transition-all duration-700 motion-reduce:transition-none ${materialized ? "scale-75 opacity-0 blur-sm" : "scale-100 opacity-100"} ${networkOpen ? "w-[min(66%,240px)]" : "w-[min(72%,340px)]"} rounded-full border-2 border-cyan-100 bg-[radial-gradient(circle_at_30%_22%,#a5f3fc_0%,#0876b8_8%,#122357_35%,#100b35_70%,#7c3aed_100%)] shadow-[0_0_16px_#fff,0_0_38px_#22d3ee,0_0_70px_#7c3aed,inset_0_0_35px_#67e8f9]`}>
                    <div className="absolute inset-[-9%] rounded-full border border-dashed border-cyan-200/70 shadow-[0_0_18px_#22d3ee66]" style={{transform: "rotate(-22deg) scaleY(.88)"}}/><div className="absolute inset-[-16%] rounded-full border border-violet-400/50 shadow-[0_0_20px_#8b5cf655]" style={{transform: "rotate(28deg) scaleY(.75)"}}/><div className="absolute inset-[4%] rounded-full border-2 border-cyan-100/60 shadow-[inset_0_0_28px_#67e8f9,0_0_12px_#22d3ee]"/>{[0,1,2,3,4].map(i => <div key={i} className="absolute inset-[8%] rounded-full border border-cyan-300/60 shadow-[0_0_8px_#22d3ee]" style={{transform: `rotate(${i*36}deg) scaleX(.45)`}} />)}
                  </div>
                  <div className={`pointer-events-none absolute inset-0 flex items-center justify-center transition-all duration-700 motion-reduce:transition-none ${materialized ? "scale-100 opacity-100 blur-0" : "scale-75 opacity-0 blur-sm"}`}>
                    <img src="/images/skipper-neural-avatar.webp" alt="" className={`object-contain mix-blend-screen transition-all duration-500 motion-reduce:transition-none ${networkOpen ? "h-[88%] max-w-[94%]" : "h-full max-w-[86%]"}`} />
                  </div>
                  <div className="absolute inset-x-[20%] bottom-[9%] flex h-[13%] items-center justify-center gap-[3px]">
                    {Array.from({length:49},(_,i) => { const wave=cinematic?.voiceWaveform ?? []; const v=wave.length ? Math.max(0,Math.min(1,wave[i%wave.length] ?? 0)) : 0; return <span key={i} className="w-[3px] rounded-full bg-cyan-100 shadow-[0_0_8px_#22d3ee,0_0_14px_#a855f7] transition-[height] duration-75" style={{height:`${Math.max(3,v*100)}%`}}/>; })}
                  </div>
                </div>
                {cinematic ? (
                  <ExecutiveOperationalPulse
                    pulseKind={cinematic.orbPulseKind}
                    cssVars={orbVars}
                    voiceWaveform={cinematic.voiceWaveform}
                    paused={cinematic.performance.animationsPaused}
                  />
                ) : null}
                <div className="pointer-events-none absolute right-2 top-2 max-w-[55%] truncate rounded-full border border-[#00A3FF]/35 bg-[#00050A]/85 px-2 py-0.5 text-[8px] font-semibold uppercase tracking-[0.16em] text-[#00A3FF] md:right-3 md:top-3 md:max-w-none md:px-3 md:py-1 md:text-[10px] md:tracking-[0.2em]">
                  {ambientPulse ? "Signal pulse" : orbStandbyLabel}
                </div>
                {voicePendingAnalytics ? (
                  <p className="pointer-events-none absolute bottom-3 left-2 z-[5] max-w-[calc(100%-1rem)] rounded-lg border border-[#00A3FF]/30 bg-[#00050A]/90 px-2 py-1 text-[9px] leading-snug text-[#00A3FF]/90 md:bottom-4 md:left-3 md:max-w-[14rem] md:text-[10px]">
                    Say site visits, active users, traffic sources, or conversions.
                  </p>
                ) : null}
                {voicePendingOperational?.intent === "inbox_audio_confirm" ? (
                  <p className="pointer-events-none absolute bottom-3 left-2 z-[5] max-w-[calc(100%-1rem)] rounded-lg border border-emerald-400/30 bg-[#00050A]/90 px-2 py-1 text-[9px] text-emerald-100/90 md:bottom-4 md:left-3 md:max-w-[14rem] md:text-[10px]">
                    Say yes to play inbox audio, or no to skip.
                  </p>
                ) : null}
              </div>
              </div>
              {networkOpen && <>
                <ExecutiveWorkforceRail side="left" agents={leftAgents} portraitIds={portraitIds} selectedAgentId={selectedAgentId} onSelect={selectAgent} />
                <ExecutiveWorkforceRail side="right" agents={rightAgents} portraitIds={portraitIds} selectedAgentId={selectedAgentId} onSelect={selectAgent} />
              </>}
            </div>
            {networkOpen && <p className="px-1 text-center text-[10px] text-slate-400">Select an employee to inspect their records. Scroll the side lists to see every returned entry. Registry status does not establish live execution.</p>}
            <div className="relative z-10 flex items-center justify-center gap-3 pb-2">
            <button
              type="button"
              title="Speak to Skipper"
              aria-label="Microphone — speak to Skipper"
              aria-pressed={voiceSttBusy || voiceListening}
              disabled={voiceBusy}
              onClick={onMicClick}
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 shadow-[0_0_24px_rgba(0,163,255,0.22)] transition hover:scale-[1.04] disabled:opacity-40 md:h-12 md:w-12 ${
                voiceSttBusy || voiceListening
                  ? "border-[#00A3FF] bg-[#00A3FF]/25 text-[#00A3FF] animate-pulse"
                  : "border-[#00A3FF]/55 bg-[#000814]/90 text-[#00A3FF] hover:bg-[#001020]"
              }`}
              style={{
                boxShadow: voiceListening
                  ? `0 0 calc(20px + ${displayIntensity * 28}px) rgba(${cinematic?.profile.glowRgb ?? "0,163,255"}, ${0.22 + displayIntensity * 0.32})`
                  : undefined,
              }}
            >
              <Mic className="h-5 w-5 md:h-6 md:w-6" />
            </button>
            <span className="text-[10px] uppercase tracking-[0.18em] text-slate-500">{micStatusLabel}</span>
            </div>
          </div>

          <ExecutiveEdgeDrawer side="left" label="Command Modules">
            <div className="space-y-2">{EXECUTIVE_PRIMARY_MODULES.map(moduleButton)}</div>
            <details className="mt-3"><summary className="cursor-pointer text-xs uppercase tracking-wider text-violet-200">More executive modules</summary><div className="mt-2 space-y-2">{EXECUTIVE_SECONDARY_MODULES.map(moduleButton)}</div></details>
          </ExecutiveEdgeDrawer>
          <ExecutiveEdgeDrawer side="right" label="Dynamic HUD" revealSignal={hudRevealSignal + selectionReveal}>
            {hudControls}
            {EXECUTIVE_DESK_EXTRA_PROMPTS[activeSubjectId]?.length ? <div className="space-y-2">{EXECUTIVE_DESK_EXTRA_PROMPTS[activeSubjectId]?.map(moduleButton)}</div> : null}
            <ExecutiveDynamicHudDisplay
              activePromptId={networkOpen && selectedAgent ? "agent_network" : activePromptId}
              summary={networkOpen && selectedAgent ? null : hudSummary}
              hudTransition={cinematic?.hudTransition}
              hudStyle={cinematic?.hudStyle}
            >
              {networkOpen && selectedAgent ? (
                <section className="space-y-3 rounded-lg border border-cyan-400/30 p-3 text-sm text-slate-200">
                  <h3 className="text-lg font-semibold text-cyan-100">{selectedAgent.name}</h3>
                  {selectedAgent.source==="desk" ? <>
                    <p className="text-cyan-300">{selectedAgent.domain} · configured command desk</p>
                    <p>Reported status: {selectedAgent.status}</p>
                    <p>Active conversations: {selectedAgent.intelligence?.activeConversations ?? "Unknown"}</p>
                    <p>Last activity: {selectedAgent.intelligence?.lastActivityAt ?? "Unknown"}</p>
                    <p className="text-xs text-slate-400">This desk is configured in the executive navigation. It is not an owner registry record or proof of delegated work.</p>
                  </> : <>
                    <p className="text-violet-300">Owned agent · read-only registry</p>
                    <p>{selectedAgent.agent.description ?? "No recorded description"}</p>
                    <p>Runtime: {selectedAgent.agent.runtimeType ?? "Unknown"}</p>
                    <p>Recorded status: {selectedAgent.status}</p>
                    <p>Building bindings: {selectedAgent.agent.assignmentStatus}</p>
                    {selectedAgent.agent.assignments.map(binding=><p key={binding.id} className="break-all text-xs">{binding.worldId} / {binding.buildingId}</p>)}
                  </>}
                  <p className="text-xs text-slate-400">Live execution, knowledge and permissions are not established by this view.</p>
                  <button type="button" onClick={()=>setSelectedAgentId(null)} className="rounded border border-cyan-400/40 px-2 py-1">Return to executive overview</button>
                </section>
              ) : hudContent}
            </ExecutiveDynamicHudDisplay>
          </ExecutiveEdgeDrawer>
        </div>
      </div>
    </ExecutiveAtmosphereCanvas>
  );
}
