"use client";

import type { CSSProperties, ReactNode } from "react";
import { Mic } from "lucide-react";
import { EXECUTIVE_COMMAND_PROMPTS } from "@/lib/executive-agent/executive-command-prompts";
import type { ExecutiveOrbCanvasProps } from "./ExecutiveOrbCanvas";
import { ExecutiveDynamicHudDisplay } from "./ExecutiveDynamicHudDisplay";
import { ExecutiveAtmosphereCanvas } from "./ExecutiveAtmosphereCanvas";
import { ExecutiveOperationalPulse } from "./ExecutiveOperationalPulse";
import type { ExecutiveCommandPromptId } from "@/lib/executive-agent/executive-command-prompts";
import type { ExecutiveCinematicPresenceState } from "@/lib/executive-agent/executive-cinematic-presence";

type OrbMode = ExecutiveOrbCanvasProps["mode"];

type Props = {
  activePromptId: ExecutiveCommandPromptId | null;
  onSelectPrompt?: (id: ExecutiveCommandPromptId) => void;
  hudSummary: string | null;
  hudContent: ReactNode;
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
  onSelectPrompt,
  hudSummary,
  hudContent,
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
  const displayIntensity = cinematic?.cinematicOrbIntensity ?? orbIntensity;
  const focusStyle = (cinematic?.commandFocusCssVars ?? {}) as CSSProperties;
  const orbVars = cinematic?.orbCssVars ?? {};
  const atmosphere = cinematic?.atmosphere;
  const atmosphereVars = cinematic?.atmosphereCssVars ?? {};

  const micStatusLabel = voiceSttBusy ? "Listening…" : voiceListening ? "Live mic" : "Speak";

  return (
    <ExecutiveAtmosphereCanvas
      className="space-y-4 bg-[#030b18] p-3 sm:p-5"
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
            Neural command interface · {voiceListening ? "Voice active" : "Standby"}
            {cinematic ? ` · ${cinematic.choreographyMode.replace(/_/g, " ")}` : ""}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(180px,0.65fr)_minmax(0,1.55fr)_minmax(240px,0.85fr)] lg:items-stretch">
          <aside className="order-2 max-h-[540px] overflow-auto rounded-sm border border-cyan-300/70 bg-gradient-to-br from-[#102b40] via-[#061322] to-[#17112e] p-3 shadow-[0_0_18px_#22d3ee55,inset_0_0_20px_#a855f733] lg:order-none"><h3 className="mb-3 text-lg font-semibold text-white">Command Modules</h3><div className="space-y-2">{EXECUTIVE_COMMAND_PROMPTS.map(p => {
  const communicationIds: string[] = ["inbox_signals", "new_registrations", "conversations_signals", "bentley_campaign"];
  if (p.id === "inbox_signals") return (
    <details key="communications-sales" className="rounded-md border border-cyan-800 bg-[#071b2c] p-2">
      <summary className="cursor-pointer px-1 py-1 text-sm font-semibold text-cyan-50">Communications &amp; Sales</summary>
      <div className="mt-2 space-y-2">
        {EXECUTIVE_COMMAND_PROMPTS.filter(p => communicationIds.includes(p.id)).map(p => <button key={p.id} type="button" onClick={() => onSelectPrompt?.(p.id)} aria-pressed={activePromptId === p.id} className={`block w-full rounded-md border px-3 py-2 text-left text-sm text-cyan-50 ${activePromptId === p.id ? "border-cyan-200 bg-cyan-500/20 shadow-[0_0_12px_#22d3ee88]" : "border-cyan-800 bg-[#071b2c] hover:border-cyan-300"}`}>{p.label}</button>)}
      </div>
    </details>
  );
  if (communicationIds.includes(p.id)) return null;
  return <button key={p.id} type="button" onClick={() => onSelectPrompt?.(p.id)} aria-pressed={activePromptId === p.id} className={`block w-full rounded-md border px-3 py-2 text-left text-sm text-cyan-50 ${activePromptId === p.id ? "border-cyan-200 bg-cyan-500/20 shadow-[0_0_12px_#22d3ee88]" : "border-cyan-800 bg-[#071b2c] hover:border-cyan-300"}`}>{p.label}</button>;
})}</div></aside>
          <div className="relative mx-auto flex min-h-[400px] w-full min-w-0 max-w-xl flex-col gap-3 lg:mx-0 lg:min-h-[540px] lg:max-w-none">
            <div
              className="pointer-events-none absolute -inset-2 rounded-[1.75rem] border opacity-70 transition-[border-color,box-shadow] duration-500 lg:-inset-3"
              style={{
                borderColor: `rgba(${cinematic?.profile.glowRgb ?? "0,163,255"}, ${0.12 + (cinematic?.profile.glowIntensity ?? 0.22) * 0.35})`,
                boxShadow: `0 0 calc(16px + var(--cmd-focus-orb-glow, 0.28) * 32px) rgba(${cinematic?.profile.glowRgb ?? "0,163,255"}, calc(var(--cmd-focus-orb-glow, 0.28) * 0.32))`,
              }}
            />
            <div className="relative flex min-h-[320px] flex-1 w-full overflow-hidden rounded-[0.5rem] border border-[#00A3FF]/70 bg-[#00050A]/90 shadow-[0_0_48px_rgba(0,163,255,0.2),inset_0_0_36px_rgba(0,183,255,0.07)]">
              {selfHostedFallbackBanner}
              <div className="relative min-h-[320px] w-full">
                <div aria-hidden className="absolute inset-0 flex items-center justify-center overflow-hidden bg-[radial-gradient(ellipse_at_center,#10285b_0%,#050d20_55%,#020611_85%)]">
                  <div className="absolute bottom-[9%] h-[13%] w-[78%] rounded-[50%] border-2 border-cyan-300 shadow-[0_0_24px_#00e5ff,inset_0_0_22px_#8b5cf6]"/>
                  <div className="relative aspect-square w-[min(72%,340px)] rounded-full border-2 border-cyan-100 bg-[radial-gradient(circle_at_30%_22%,#a5f3fc_0%,#0876b8_8%,#122357_35%,#100b35_70%,#7c3aed_100%)] shadow-[0_0_16px_#fff,0_0_38px_#22d3ee,0_0_70px_#7c3aed,inset_0_0_35px_#67e8f9]">
                    <div className="absolute inset-[-9%] rounded-full border border-dashed border-cyan-200/70 shadow-[0_0_18px_#22d3ee66]" style={{transform: "rotate(-22deg) scaleY(.88)"}}/><div className="absolute inset-[-16%] rounded-full border border-violet-400/50 shadow-[0_0_20px_#8b5cf655]" style={{transform: "rotate(28deg) scaleY(.75)"}}/><div className="absolute inset-[4%] rounded-full border-2 border-cyan-100/60 shadow-[inset_0_0_28px_#67e8f9,0_0_12px_#22d3ee]"/>{[0,1,2,3,4].map(i => <div key={i} className="absolute inset-[8%] rounded-full border border-cyan-300/60 shadow-[0_0_8px_#22d3ee]" style={{transform: `rotate(${i*36}deg) scaleX(.45)`}} />)}
                  </div>
                  <div className="absolute inset-x-[5%] flex h-[35%] items-center justify-center gap-[3px]">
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

          <div
            className="flex h-[clamp(320px,48dvh,480px)] min-h-[320px] min-w-0 transition-[transform,opacity] duration-500 lg:h-[540px] lg:min-h-0"
            style={{
              transform: cinematic?.commandFocus.active ? `scale(var(--cmd-focus-hud-scale, 1.008))` : undefined,
              opacity: cinematic?.commandFocus.active ? 1 : 0.98,
            }}
          >
            <ExecutiveDynamicHudDisplay
              activePromptId={activePromptId}
              summary={hudSummary}
              hudTransition={cinematic?.hudTransition}
              hudStyle={cinematic?.hudStyle}
              fillHeight
            >
              {hudContent}
            </ExecutiveDynamicHudDisplay>
          </div>
        </div>
      </div>
    </ExecutiveAtmosphereCanvas>
  );
}
