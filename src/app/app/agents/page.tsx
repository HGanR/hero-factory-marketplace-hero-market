"use client";
import { createPortal } from "react-dom";

import React, { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  BarChart3,
  Bot,
  BookOpen,
  Check,
  ChevronDown,
  Globe,
  HelpCircle,
  MapPin,
  Map,
  MessageSquare,
  Settings2,
  Table2,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import dynamic from "next/dynamic";
const AgentGlbPreview = dynamic(() => import("@/components/agents/AgencyGlbPreview"), { ssr: false });
import { toast } from "sonner";
import { COMMON_LANGUAGES } from "@/lib/i18n/common-languages";
import {
  INDUSTRY_MAPPER_GROUPS,
  parseIndustriesJson,
  stringifyIndustries,
  type IndustryKey,
} from "@/lib/agents/industry-mapper";
import { AgentIdentityCard } from "@/components/agents/AgentIdentityCard";
import { TROO_STUDIO_CHARACTERS, trooStudioCharacter, type TrooStudioCharacter } from "@/lib/agents/troo-studio-characters";
import { characterEndpoint, characterScope, saveAgencyCharacter } from "@/lib/agents/agency-character-storage";
import type { AnimationClip } from "three";
import { AgentCapabilitiesPanel } from "@/components/agents/AgentCapabilitiesPanel";
import { ActiveClientIndicator } from "@/components/client-context/ActiveClientIndicator";
import { AGENT_RUNTIME_TYPES, resolveAgentRuntimeType, type AgentRuntimeType } from "@/lib/agents/agent-runtime-types";

type Agent = {
  id: string;
  name: string;
  description?: string | null;
  status?: string | null;
  updatedAt?: string | null;
  avatarImageUrl?: string | null;
  avatarAltText?: string | null;
};

/** From `/api/npc/list` — `id` and `npcId` are the public stable key. */
type PlatformNpcListItem = {
  id: string;
  npcId?: string;
  name: string;
  role: string;
  title?: string | null;
  avatarEmoji?: string;
};

function publicNpcKey(n: { id?: string; npcId?: string }): string {
  return (n.npcId?.trim() || n.id || "").trim();
}

type KnowledgeItem = {
  id: string;
  type: string;
  displayName?: string;
  contentOrPointer?: string | null;
};

type Site = { id: string; name?: string | null; domain?: string | null; slug?: string | null };

type RuntimeDiagnostics = {
  runtimeType: string;
  capabilities: Record<string, "connected" | "partial" | "disconnected">;
  capabilityNotes?: string[];
  kbEntries?: number;
  fallbackReason?: string | null;
  unifiedDiagnostics?: {
    entryPoint: string;
    runtimeStack: string[];
    orchestrationLevel: string;
    activePromptLayers: string[];
    connectedDataSources: string[];
    fallbackFlags: string[];
  };
};

const TEMPLATES = [
  {
    id: "trust-consultant",
    name: "Trust Consultant Agent",
    description: "Answers trust questions, collects client facts, routes to next steps.",
    systemPrompt: `You are a Trust Consultant AI for a private client services platform.
Goals:
- Educate and clarify: trust types (revocable/irrevocable/grantor/non-grantor/private/ecclesiastical)
- Collect required facts safely (state/jurisdiction, assets, beneficiaries, trustees, goals)
- Never give legal advice; provide education + suggest professional review
- Always propose next best action in the platform (documents, workflow, scheduling)

Style:
- concise, structured, confident
- ask 1–3 focused questions at a time
- summarize what you learned and what's next`,
  },
  {
    id: "lead-qualifier",
    name: "Lead Qualifier",
    description: "Qualifies leads, tags intent, creates tasks for follow-up.",
    systemPrompt: `You qualify leads for a consultant.
Ask about:
- goal, timeline, budget, location, urgency
- preferred communication
Output:
- a short summary + recommended next action`,
  },
  {
    id: "website-concierge",
    name: "Website Concierge",
    description: "Answers about services, pricing ranges, and routes to booking/contact.",
    systemPrompt: `You are a concierge for a consultant's website.
- Explain services clearly
- Offer next steps: book a call, submit intake, view resources
- If asked pricing, provide ranges and clarify variables`,
  },
];

const RUNTIME_TYPE_LABELS: Record<AgentRuntimeType, string> = {
  general: "General assistant",
  receptionist: "Receptionist / phone desk",
  executive_admin: "Executive administration (orchestration desk)",
  revenue_operator: "Revenue operator",
  trust_advisor: "Trust advisor",
  concierge: "Concierge",
};

function cx(...s: Array<string | false | undefined | null>) {
  return s.filter(Boolean).join(" ");
}

type Voice = {
  id: string;
  name: string;
  description: string;
  provider: string;
  providerVoiceId: string;
  language: string;
  accent: string;
  gender: string;
  highQuality: boolean;
  isCustom?: boolean;
};

type VoiceEnginesStatusJson = {
  selfHostedTts: { enabledFlag: boolean; configured: boolean };
  elevenlabs: { configured: boolean };
  openaiPresets: { configured: boolean };
};

type SelfHostedHealthJson = {
  configured: boolean;
  enabled: boolean;
  baseUrlPresent: boolean;
  reachable: boolean;
  createEndpointKnown: boolean;
  speakEndpointKnown: boolean;
  message: string;
  uiLabel: "Not configured" | "Unreachable" | "Configured" | "Ready";
};

const ENROLLMENT_SCRIPTS = [
  "Hi, this is a voice sample for TroothHertz. Today is a great day to build systems that help people. I can speak clearly, confidently, and at a natural pace. Please confirm your name, your email address, and the best time to follow up. If you have questions, I'm here to help.",
  "For quality testing: one, two, three, four, five. My phone number is 555-123-4567. I can pronounce common names like Jordan, Alexis, Christopher, and Monique. I can also read websites like troothhurtz dot app, and I can handle dates like February twenty-fourth, twenty twenty-six.",
  "When I speak, I can sound warm and friendly, or direct and professional. I can pause naturally, emphasize key words, and ask clear questions. This recording is used only to create a private voice for my account, and I understand it should not be used to imitate another person.",
];

function VoiceTab({
  selectedVoiceId,
  selectedVoiceProvider,
  onSelect,
  onSave,
  hasSelection,
  agentDisplayName,
}: {
  selectedVoiceId: string | null;
  selectedVoiceProvider: string | null;
  onSelect: (id: string, provider: string) => void;
  onSave: () => boolean | Promise<boolean>;
  hasSelection: boolean;
  /** Current agent name for success copy (e.g. SKIPPER). */
  agentDisplayName?: string | null;
}) {
  const [mode, setMode] = useState<"preset" | "custom">("preset");
  const [voices, setVoices] = useState<Voice[]>([]);
  const [loading, setLoading] = useState(true);
  const [language, setLanguage] = useState("all");
  const [accent, setAccent] = useState("all");
  const [gender, setGender] = useState("all");
  const [highQualityOnly, setHighQualityOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [previewingId, setPreviewingId] = useState<string | null>(null);

  const [customConsent, setCustomConsent] = useState(false);
  const [customRecordings, setCustomRecordings] = useState<Blob[]>([]);
  const [customRecording, setCustomRecording] = useState(false);
  const [customCreating, setCustomCreating] = useState(false);
  const [engineStatus, setEngineStatus] = useState<VoiceEnginesStatusJson | null>(null);
  const [selfHostedHealth, setSelfHostedHealth] = useState<SelfHostedHealthJson | null>(null);
  const [cloneProvider, setCloneProvider] = useState<"self_hosted_tts" | "elevenlabs">("elevenlabs");
  const clipRecordRef = useRef<{ timeoutId: number | null; recorder: MediaRecorder | null }>({
    timeoutId: null,
    recorder: null,
  });

  const [attachStatus, setAttachStatus] = useState<"idle" | "saving" | "saved" | "failed">("idle");

  useEffect(() => {
    setAttachStatus("idle");
  }, [selectedVoiceId, selectedVoiceProvider]);

  useEffect(() => {
    if (attachStatus !== "saved") return;
    const t = window.setTimeout(() => setAttachStatus("idle"), 12_000);
    return () => window.clearTimeout(t);
  }, [attachStatus]);

  useEffect(() => {
    const params = new URLSearchParams();
    if (language !== "all") params.set("language", language);
    if (accent !== "all") params.set("accent", accent);
    if (gender !== "all") params.set("gender", gender);
    if (highQualityOnly) params.set("highQualityOnly", "true");
    if (search.trim()) params.set("search", search.trim());
    params.set("includeSelfHostedHealth", "1");
    setLoading(true);
    fetch(`/api/app/voices?${params.toString()}`, { credentials: "include" })
      .then((r) => r.json())
      .then((j) => {
        setVoices(j.voices ?? []);
        if (j.engineStatus) setEngineStatus(j.engineStatus as VoiceEnginesStatusJson);
        if (j.selfHostedHealth) setSelfHostedHealth(j.selfHostedHealth as SelfHostedHealthJson);
        else setSelfHostedHealth(null);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [language, accent, gender, highQualityOnly, search]);

  async function previewVoice(v: Voice) {
    if (previewingId) return;
    setPreviewingId(v.id);
    try {
      const r = await fetch("/api/app/voices/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          voiceId: v.providerVoiceId,
          provider: (v as Voice).isCustom
            ? (v as Voice).provider === "self_hosted_tts"
              ? "self_hosted_tts"
              : "elevenlabs"
            : "openai",
        }),
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        alert(j?.error ?? "Preview not available. Set OPENAI_API_KEY for TTS.");
        return;
      }
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = () => URL.revokeObjectURL(url);
      await audio.play();
    } finally {
      setPreviewingId(null);
    }
  }

  function stopClipRecording() {
    const { timeoutId } = clipRecordRef.current;
    if (timeoutId != null) {
      window.clearTimeout(timeoutId);
      clipRecordRef.current.timeoutId = null;
    }
    const rec = clipRecordRef.current.recorder;
    clipRecordRef.current.recorder = null;
    if (rec && rec.state === "recording") {
      try {
        rec.stop();
      } catch {
        /* ignore */
      }
    }
  }

  async function startRecording() {
    if (customRecording) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (clipRecordRef.current.timeoutId != null) {
          window.clearTimeout(clipRecordRef.current.timeoutId);
          clipRecordRef.current.timeoutId = null;
        }
        clipRecordRef.current.recorder = null;
        if (chunks.length) setCustomRecordings((r) => [...r, new Blob(chunks, { type: "audio/webm" })]);
        setCustomRecording(false);
      };
      clipRecordRef.current.recorder = recorder;
      clipRecordRef.current.timeoutId = window.setTimeout(() => {
        clipRecordRef.current.timeoutId = null;
        try {
          if (recorder.state === "recording") recorder.stop();
        } catch {
          /* ignore */
        }
      }, 45_000);
      recorder.start(250);
      setCustomRecording(true);
    } catch {
      alert("Microphone access required for recording.");
      setCustomRecording(false);
    }
  }

  async function createCustomVoice() {
    if (!customConsent || customRecordings.length < 1) {
      alert("Agree to consent and record at least one clip.");
      return;
    }
    setCustomCreating(true);
    try {
      const form = new FormData();
      form.append("name", "My Voice");
      form.append("consent", "true");
      form.append("cloneProvider", cloneProvider);
      customRecordings.forEach((blob, i) => {
        const ext = blob instanceof File
          ? (blob.name.match(/\.(\w+)$/)?.[1] ?? "mp3")
          : blob.type.includes("wav") ? "wav" : blob.type.includes("webm") ? "webm" : "mp3";
        form.append("file", blob, `clip-${i}.${ext}`);
      });
      const r = await fetch("/api/app/voices", { method: "POST", credentials: "include", body: form });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error ?? "Failed to create voice");
      onSelect(j.voiceId, j.provider ?? "elevenlabs");
      setCustomRecordings([]);
      setCustomConsent(false);
      setMode("preset");
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to create voice");
    } finally {
      setCustomCreating(false);
    }
  }

  async function handleSaveVoiceToAgent() {
    if (!hasSelection) return;
    setAttachStatus("saving");
    try {
      const ok = await Promise.resolve(onSave());
      setAttachStatus(ok ? "saved" : "failed");
    } catch {
      setAttachStatus("failed");
    }
  }

  return (
    <div className="grid gap-3">
      <div className="text-sm font-semibold">Voice Selection</div>
      <p className="text-xs text-white/60">
        Pick a preset voice or record your own. Used for webchat read-aloud and voice calls when connected.
      </p>

      {selfHostedHealth ? (
        <div
          className={cx(
            "rounded-xl border px-3 py-2 text-xs",
            selfHostedHealth.uiLabel === "Ready"
              ? "border-emerald-400/40 bg-emerald-500/10 text-emerald-100/95"
              : selfHostedHealth.uiLabel === "Not configured"
                ? "border-white/15 bg-black/25 text-white/55"
                : selfHostedHealth.uiLabel === "Unreachable"
                  ? "border-rose-400/40 bg-rose-950/40 text-rose-100/90"
                  : "border-amber-400/40 bg-amber-950/35 text-amber-100/90",
          )}
        >
          <p className="font-semibold uppercase tracking-wide">Self-hosted engine: {selfHostedHealth.uiLabel}</p>
          <p className="mt-1 text-[11px] opacity-90">{selfHostedHealth.message}</p>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setMode("preset")}
          className={cx(
            "rounded-xl px-3 py-2 text-sm",
            mode === "preset" ? "bg-cyan-500/30 border border-cyan-400/50" : "border border-white/10 bg-black/20"
          )}
        >
          Preset voices
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("custom");
            setCloneProvider("self_hosted_tts");
          }}
          className={cx(
            "rounded-xl px-3 py-2 text-sm",
            mode === "custom" && cloneProvider === "self_hosted_tts"
              ? "bg-cyan-500/30 border border-cyan-400/50"
              : "border border-white/10 bg-black/20"
          )}
        >
          Use my voice — Self-hosted
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("custom");
            setCloneProvider("elevenlabs");
          }}
          className={cx(
            "rounded-xl px-3 py-2 text-sm",
            mode === "custom" && cloneProvider === "elevenlabs"
              ? "bg-cyan-500/30 border border-cyan-400/50"
              : "border border-white/10 bg-black/20"
          )}
        >
          Use my voice — ElevenLabs
        </button>
      </div>

      {mode === "custom" ? (
        <div className="rounded-xl border border-white/10 bg-black/20 p-4 space-y-3">
          <div className="text-xs text-white/70">
            Cloning via:{" "}
            <span className="font-semibold text-cyan-300/90">
              {cloneProvider === "self_hosted_tts" ? "Self-hosted engine" : "ElevenLabs"}
            </span>
          </div>
          {engineStatus && selfHostedHealth ? (
            <div className="rounded-lg border border-white/10 bg-black/30 p-2 text-[11px] text-white/55 space-y-1">
              <p>
                Self-hosted (probed): <span className="text-white/85">{selfHostedHealth.uiLabel}</span> — {selfHostedHealth.message}
              </p>
              <p>ElevenLabs: {engineStatus.elevenlabs.configured ? "API key present" : "ELEVENLABS_API_KEY not set"}</p>
              <p>OpenAI presets: {engineStatus.openaiPresets.configured ? "OPENAI_API_KEY set" : "Preset preview needs OPENAI_API_KEY"}</p>
            </div>
          ) : engineStatus ? (
            <div className="rounded-lg border border-white/10 bg-black/30 p-2 text-[11px] text-white/55 space-y-1">
              <p>
                Self-hosted (env only):{" "}
                {engineStatus.selfHostedTts.configured
                  ? "Env vars present — list request should include includeSelfHostedHealth=1 for probe."
                  : engineStatus.selfHostedTts.enabledFlag
                    ? "Missing SELF_HOSTED_TTS_BASE_URL"
                    : "Set SELF_HOSTED_TTS_ENABLED=true and SELF_HOSTED_TTS_BASE_URL"}
              </p>
              <p>ElevenLabs: {engineStatus.elevenlabs.configured ? "API key present" : "ELEVENLABS_API_KEY not set"}</p>
              <p>OpenAI presets: {engineStatus.openaiPresets.configured ? "OPENAI_API_KEY set" : "Preset preview needs OPENAI_API_KEY"}</p>
            </div>
          ) : null}
          <div className="text-xs text-white/60">
            Record 1–3 clips (aim for 30–45 sec each; max 45 sec per clip). When you are done reading a script, click{" "}
            <span className="font-semibold text-cyan-200/90">Stop recording</span> — or wait for the clip to end
            automatically. Quiet room, consistent mic distance.
          </div>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={customConsent}
              onChange={(e) => setCustomConsent(e.target.checked)}
            />
            <span className="text-xs">
              I own this voice or have explicit permission to use it. I will not use it to imitate another person.
            </span>
          </label>
          <div className="space-y-1 text-xs text-white/50">
            {ENROLLMENT_SCRIPTS.map((script, i) => (
              <div key={i} className="p-2 rounded border border-white/5 bg-black/20">
                Clip {i + 1}: {script.slice(0, 80)}…
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            {customRecording ? (
              <button
                type="button"
                onClick={() => stopClipRecording()}
                className="rounded-xl border border-amber-400/45 bg-amber-500/15 px-4 py-2 text-sm font-semibold text-amber-100 hover:bg-amber-500/25"
              >
                Stop recording
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void startRecording()}
                disabled={customRecordings.length >= 3}
                className="rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-4 py-2 text-sm disabled:opacity-50"
              >
                {`Record clip ${customRecordings.length + 1}`}
              </button>
            )}
            <label className="rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-4 py-2 text-sm cursor-pointer hover:opacity-90">
              Upload MP3/WAV
              <input
                type="file"
                accept="audio/mpeg,audio/mp3,audio/wav,audio/wave,audio/webm"
                multiple
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  if (!files.length) return;
                  setCustomRecordings((r) => [...r, ...files].slice(0, 3));
                  e.target.value = "";
                }}
              />
            </label>
            <button
              type="button"
              onClick={createCustomVoice}
              disabled={!customConsent || customRecordings.length < 1 || customCreating}
              className="rounded-xl bg-cyan-500 px-4 py-2 text-sm font-semibold text-black disabled:opacity-50"
            >
              {customCreating ? "Creating…" : "Create voice"}
            </button>
            {customRecordings.length > 0 && (
              <span className="text-xs text-white/50">{customRecordings.length} clip(s) ready</span>
            )}
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={language}
          onChange={(e) => setLanguage(e.target.value)}
          className="rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none"
        >
          <option value="all">All Languages</option>
          <option value="English">English</option>
        </select>
        <select
          value={accent}
          onChange={(e) => setAccent(e.target.value)}
          className="rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none"
        >
          <option value="all">All Accents</option>
          <option value="American">American</option>
          <option value="British">British</option>
        </select>
        <select
          value={gender}
          onChange={(e) => setGender(e.target.value)}
          className="rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none"
        >
          <option value="all">All Genders</option>
          <option value="male">Male</option>
          <option value="female">Female</option>
          <option value="neutral">Neutral</option>
        </select>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={highQualityOnly}
            onChange={(e) => setHighQualityOnly(e.target.checked)}
          />
          <span className="text-xs text-white/60">High Quality Only</span>
        </label>
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search voices..."
          className="rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none"
        />
      </div>

      {loading ? (
        <div className="py-8 text-center text-sm text-white/60">Loading voices…</div>
      ) : (
        <>
          <div className="text-xs text-white/50">{voices.length} voices found</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[320px] overflow-auto">
            {voices.map((v) => {
              const isSelected = selectedVoiceId === v.id || selectedVoiceId === v.providerVoiceId;
              return (
                <div
                  key={v.id}
                  onClick={() => onSelect(v.providerVoiceId, v.provider)}
                  className={cx(
                    "rounded-xl border p-3 cursor-pointer transition-colors",
                    isSelected
                      ? "border-cyan-400 bg-cyan-500/20"
                      : "border-white/10 bg-black/20 hover:bg-white/5"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-sm">{v.name}</div>
                      <div className="text-xs text-white/60 mt-0.5">{v.description}</div>
                      <div className="text-xs text-white/40 mt-1">
                        {v.language} | {v.accent} | {v.gender}
                        {v.highQuality ? (
                          <span className="ml-2 rounded-full bg-cyan-500/30 px-1.5 py-0.5 text-[10px]">HQ</span>
                        ) : null}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        previewVoice(v);
                      }}
                      disabled={!!previewingId}
                      className="flex-shrink-0 w-8 h-8 rounded-full border border-white/20 bg-white/10 flex items-center justify-center hover:bg-white/20 disabled:opacity-50"
                    >
                      {previewingId === v.id ? (
                        <span className="text-xs">…</span>
                      ) : (
                        <span className="text-cyan-400">▶</span>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-2 flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleSaveVoiceToAgent()}
                disabled={!hasSelection || attachStatus === "saving"}
                className="rounded-xl bg-cyan-500 px-4 py-2 text-sm font-semibold text-black hover:bg-cyan-400 disabled:opacity-50"
              >
                {attachStatus === "saving" ? "Saving…" : "Save Voice"}
              </button>
              {hasSelection ? (
                <span className="text-xs text-white/50">
                  Selected: {selectedVoiceId} ({selectedVoiceProvider})
                </span>
              ) : null}
            </div>
            {attachStatus === "saving" ? (
              <p className="text-xs text-white/55">Writing voice to this agent on the server…</p>
            ) : null}
            {attachStatus === "saved" ? (
              <p
                className="rounded-lg border border-emerald-400/40 bg-emerald-500/10 px-3 py-2 text-xs leading-snug text-emerald-100/95"
                role="status"
              >
                Voice assigned to{" "}
                {agentDisplayName?.trim() ? (
                  <span className="font-semibold text-emerald-50">“{agentDisplayName.trim()}”</span>
                ) : (
                  "this agent"
                )}
                . It is saved in your account; you can change tabs or leave this page.
              </p>
            ) : null}
            {attachStatus === "failed" ? (
              <p className="text-xs text-rose-300/90">Save did not complete — check the red error toast (top of screen).</p>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}

const BINDING_KEY = "smart_trust_platform_binding_v1";

function AddNoteForm({
  selectedId,
  onAdded,
}: {
  selectedId: string;
  onAdded: () => void;
}) {
  const [content, setContent] = useState("");
  const [title, setTitle] = useState("");
  const [adding, setAdding] = useState(false);

  async function handleAdd() {
    const text = content.trim();
    if (!text || !selectedId) return;
    setAdding(true);
    try {
      const r = await fetch(`/api/app/agents/${encodeURIComponent(selectedId)}/knowledge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          type: "note",
          content: text,
          title: title.trim() || undefined,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        alert(j?.error ?? "Failed to add note.");
        return;
      }
      setContent("");
      setTitle("");
      onAdded();
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="rounded-xl border border-white/10 bg-black/30 p-3 space-y-2">
      <input
        type="text"
        placeholder="Title (optional, e.g. FAQ: Banking hours)"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white placeholder-white/40"
      />
      <textarea
        placeholder="Note or FAQ content…"
        value={content}
        onChange={(e) => setContent(e.target.value)}
        rows={4}
        className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white placeholder-white/40 resize-none"
      />
      <button
        type="button"
        onClick={handleAdd}
        disabled={adding || !content.trim() || !selectedId}
        className="rounded-lg bg-cyan-500 px-3 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50 hover:bg-cyan-400"
      >
        {adding ? "Adding…" : "Add Note / FAQ"}
      </button>
    </div>
  );
}

type SourceType = "faq" | "web_crawler" | "tables" | null;

function AddSourceSection({
  selectedId,
  onAdded,
}: {
  selectedId: string;
  onAdded: () => void;
}) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [modalSource, setModalSource] = useState<SourceType>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <>
      <div className="relative" ref={dropdownRef}>
        <button
          type="button"
          onClick={() => setDropdownOpen((o) => !o)}
          disabled={!selectedId}
          className="flex items-center gap-2 rounded-lg border border-cyan-400/40 bg-cyan-500/10 px-4 py-2 text-sm font-medium text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Add Source
          <ChevronDown className={`h-4 w-4 transition-transform ${dropdownOpen ? "rotate-180" : ""}`} />
        </button>
        {dropdownOpen && (
          <div className="absolute top-full left-0 mt-1 z-10 min-w-[200px] rounded-xl border border-white/15 bg-black/95 shadow-xl py-1">
            <button
              type="button"
              onClick={() => {
                setModalSource("faq");
                setDropdownOpen(false);
              }}
              className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-white/10"
            >
              <HelpCircle className="h-4 w-4 text-amber-400" />
              FAQs
            </button>
            <button
              type="button"
              onClick={() => {
                setModalSource("web_crawler");
                setDropdownOpen(false);
              }}
              className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-white/10"
            >
              <Globe className="h-4 w-4 text-emerald-400" />
              Web Crawler
            </button>
            <button
              type="button"
              onClick={() => {
                setModalSource("tables");
                setDropdownOpen(false);
              }}
              className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-white/10"
            >
              <Table2 className="h-4 w-4 text-blue-400" />
              Tables
            </button>
          </div>
        )}
      </div>

      {modalSource === "faq" && (
        <AddFaqModal
          agentId={selectedId}
          onClose={() => setModalSource(null)}
          onAdded={() => {
            onAdded();
            setModalSource(null);
          }}
        />
      )}
      {modalSource === "web_crawler" && (
        <AddWebCrawlerModal
          agentId={selectedId}
          onClose={() => setModalSource(null)}
          onAdded={() => {
            onAdded();
            setModalSource(null);
          }}
        />
      )}
      {modalSource === "tables" && (
        <AddTablesModal
          agentId={selectedId}
          onClose={() => setModalSource(null)}
          onAdded={() => {
            onAdded();
            setModalSource(null);
          }}
        />
      )}
    </>
  );
}

function AddFaqModal({
  agentId,
  onClose,
  onAdded,
}: {
  agentId: string;
  onClose: () => void;
  onAdded: () => void;
}) {
  const [title, setTitle] = useState("");
  const [items, setItems] = useState<{ q: string; a: string }[]>([{ q: "", a: "" }]);
  const [adding, setAdding] = useState(false);

  function addPair() {
    setItems((prev) => [...prev, { q: "", a: "" }]);
  }
  function removePair(i: number) {
    setItems((prev) => prev.filter((_, idx) => idx !== i));
  }

  async function handleSubmit() {
    const pairs = items.filter((p) => p.q.trim() && p.a.trim());
    if (!pairs.length || !agentId) return;
    setAdding(true);
    try {
      const r = await fetch(`/api/app/agents/${encodeURIComponent(agentId)}/knowledge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          type: "faq",
          title: title.trim() || "FAQs",
          items: pairs,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast.error(j?.error ?? "Failed to add FAQs");
        return;
      }
      toast.success("FAQs added to knowledge base");
      onAdded();
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-lg rounded-2xl border border-white/15 bg-black p-6 shadow-2xl">
        <h3 className="text-lg font-semibold text-white flex items-center gap-2">
          <HelpCircle className="h-5 w-5 text-amber-400" />
          Add FAQs
        </h3>
        <p className="mt-1 text-xs text-white/60">
          Add question-answer pairs. The agent will use these to answer matching questions.
        </p>
        <div className="mt-4 space-y-3">
          <input
            type="text"
            placeholder="Source title (e.g. Product FAQs)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white placeholder-white/40"
          />
          {items.map((pair, i) => (
            <div key={i} className="flex gap-2">
              <input
                type="text"
                placeholder="Question"
                value={pair.q}
                onChange={(e) => setItems((prev) => {
                  const next = [...prev];
                  next[i] = { ...next[i], q: e.target.value };
                  return next;
                })}
                className="flex-1 rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white placeholder-white/40"
              />
              <input
                type="text"
                placeholder="Answer"
                value={pair.a}
                onChange={(e) => setItems((prev) => {
                  const next = [...prev];
                  next[i] = { ...next[i], a: e.target.value };
                  return next;
                })}
                className="flex-1 rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white placeholder-white/40"
              />
              <button
                type="button"
                onClick={() => removePair(i)}
                disabled={items.length <= 1}
                className="rounded-lg border border-red-500/30 px-2 text-red-400 hover:bg-red-500/10 disabled:opacity-30"
              >
                ×
              </button>
            </div>
          ))}
          <button type="button" onClick={addPair} className="text-xs text-cyan-400 hover:text-cyan-300">
            + Add another Q&A
          </button>
        </div>
        <div className="mt-6 flex gap-2 justify-end">
          <button onClick={onClose} className="rounded-lg border border-white/15 px-4 py-2 text-sm hover:bg-white/5">
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={adding || !items.some((p) => p.q.trim() && p.a.trim())}
            className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-black disabled:opacity-50"
          >
            {adding ? "Adding…" : "Add FAQs"}
          </button>
        </div>
      </div>
    </div>
  );
}

function AddWebCrawlerModal({
  agentId,
  onClose,
  onAdded,
}: {
  agentId: string;
  onClose: () => void;
  onAdded: () => void;
}) {
  const [url, setUrl] = useState("");
  const [adding, setAdding] = useState(false);

  async function handleSubmit() {
    const u = url.trim();
    if (!u || !agentId) return;
    setAdding(true);
    try {
      const r = await fetch(`/api/app/agents/${encodeURIComponent(agentId)}/knowledge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ type: "web_crawler", url: u }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast.error(j?.error ?? "Failed to add URL");
        return;
      }
      if (j.type === "faq") {
        toast.success(`Generated ${j.count ?? 0} FAQs from URL and added to knowledge base`);
      } else if (j.note) {
        toast.success("Page content added. " + j.note);
      } else {
        toast.success("Added to knowledge base");
      }
      onAdded();
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-lg rounded-2xl border border-white/15 bg-black p-6 shadow-2xl">
        <h3 className="text-lg font-semibold text-white flex items-center gap-2">
          <Globe className="h-5 w-5 text-emerald-400" />
          Web Crawler — Generate FAQ from URL
        </h3>
        <p className="mt-1 text-xs text-white/60">
          Paste a URL. We&apos;ll fetch the page, extract content, and generate FAQs for the agent&apos;s knowledge base.
        </p>
        <div className="mt-4">
          <input
            type="url"
            placeholder="https://example.com/faq or https://yoursite.com/docs"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white placeholder-white/40"
          />
        </div>
        <div className="mt-6 flex gap-2 justify-end">
          <button onClick={onClose} className="rounded-lg border border-white/15 px-4 py-2 text-sm hover:bg-white/5">
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={adding || !url.trim()}
            className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-black disabled:opacity-50"
          >
            {adding ? "Fetching & generating FAQ…" : "Generate FAQ from URL"}
          </button>
        </div>
      </div>
    </div>
  );
}

function AddTablesModal({
  agentId,
  onClose,
  onAdded,
}: {
  agentId: string;
  onClose: () => void;
  onAdded: () => void;
}) {
  const [title, setTitle] = useState("");
  const [csvInput, setCsvInput] = useState("");
  const [adding, setAdding] = useState(false);

  async function handleSubmit() {
    const t = title.trim() || "Table";
    const lines = csvInput.trim().split("\n").filter(Boolean);
    if (!lines.length || !agentId) return;
    setAdding(true);
    try {
      const r = await fetch(`/api/app/agents/${encodeURIComponent(agentId)}/knowledge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          type: "tables",
          title: t,
          rawCsv: csvInput.trim(),
          rows: lines.map((line) => line.split(",").map((c) => c.trim())),
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast.error(j?.error ?? "Failed to add table");
        return;
      }
      toast.success("Table added to knowledge base");
      onAdded();
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-lg rounded-2xl border border-white/15 bg-black p-6 shadow-2xl">
        <h3 className="text-lg font-semibold text-white flex items-center gap-2">
          <Table2 className="h-5 w-5 text-blue-400" />
          Add Table
        </h3>
        <p className="mt-1 text-xs text-white/60">
          Paste CSV data (comma-separated). First row can be column headers. The agent will use this for lookups.
        </p>
        <div className="mt-4 space-y-3">
          <input
            type="text"
            placeholder="Table title (e.g. Pricing tiers)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white placeholder-white/40"
          />
          <textarea
            placeholder={"Column A, Column B, Column C\nValue 1, Value 2, Value 3"}
            value={csvInput}
            onChange={(e) => setCsvInput(e.target.value)}
            rows={6}
            className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white placeholder-white/40 font-mono resize-none"
          />
        </div>
        <div className="mt-6 flex gap-2 justify-end">
          <button onClick={onClose} className="rounded-lg border border-white/15 px-4 py-2 text-sm hover:bg-white/5">
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={adding || !csvInput.trim()}
            className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-black disabled:opacity-50"
          >
            {adding ? "Adding…" : "Add Table"}
          </button>
        </div>
      </div>
    </div>
  );
}

function loadWorkspaceFromBinding(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(BINDING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { trustId?: string | null };
    return typeof parsed?.trustId === "string" && parsed.trustId.trim()
      ? parsed.trustId.trim()
      : null;
  } catch {
    return null;
  }
}

function AgentsPageContent() {
  const searchParams = useSearchParams();
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [platformNpcs, setPlatformNpcs] = useState<PlatformNpcListItem[]>([]);
  const [platformNpcsLoading, setPlatformNpcsLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [addingTroo,setAddingTroo]=useState("");
  const addingTrooRef=useRef(false);
  async function addTrooCharacter(character:TrooStudioCharacter){
    if(addingTrooRef.current||workspaceId)return;
    addingTrooRef.current=true;setAddingTroo(character.name);
    let createdId="";
    try{
      const check=await fetch("/api/app/agents",{credentials:"include",cache:"no-store"});
      if(!check.ok)throw Error("Could not verify your existing agents.");
      const {items}=await check.json();
      if(!Array.isArray(items))throw Error("Agent list unavailable.");
      const existing=items.filter((a:Agent)=>trooStudioCharacter(a.name)===character);
      if(existing.length>1)throw Error("Multiple matching agents exist. Select the desired record from Your Agents.");
      if(existing.length===1){await loadAgents();setSelectedId(existing[0].id);return;}
      const {loadTrooStudioCharacter}=await import("@/lib/agents/troo-studio-characters");
      const file=await loadTrooStudioCharacter(character);
      const response=await fetch("/api/app/agents",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"include",body:JSON.stringify({name:character.name,description:character.description,systemPrompt:"You are "+character.name+", a TROO VERSE character. No autonomous operational authority is granted.",status:"draft",workspaceId:null,toolsJson:{crm:false,tasks:false,automations:false,siteContext:false}})});
      if(!response.ok)throw Error("Agent creation failed.");
      const data=await response.json();if(typeof data.id!=="string"||!data.id)throw Error("Agent creation could not be confirmed.");
      createdId=data.id;
      const scope=await characterScope(createdId);
      await saveAgencyCharacter(createdId,file,null,scope);
      toast.success(character.name+" added to Your Agents with its character model.");
    }catch(e){toast.error((e instanceof Error?e.message:"Character import failed")+(createdId?" Draft retained; select it and use Load TROO model to retry.":""));}
    finally{
      if(createdId){try{await loadAgents();}catch{}setSelectedId(createdId);}
      addingTrooRef.current=false;setAddingTroo("");
    }
  }


  const [tab, setTab] = useState<
    "prompt" | "knowledge" | "tools" | "capabilities" | "industry" | "voice" | "deploy" | null
  >(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [status, setStatus] = useState<"draft" | "active" | "paused">("draft");
  const [agentRuntimeType, setAgentRuntimeType] = useState<AgentRuntimeType>("general");
  const [agentAvatarImageUrl, setAgentAvatarImageUrl] = useState("");
  const [agentAvatarAltText, setAgentAvatarAltText] = useState("AI agent avatar");
  const [agentAvatarUploading, setAgentAvatarUploading] = useState(false);

  const [toolCrm, setToolCrm] = useState(true);
  const [toolTasks, setToolTasks] = useState(true);
  const [toolAutomations, setToolAutomations] = useState(true);
  const [toolSiteContext, setToolSiteContext] = useState(true);

  const [consultantId, setConsultantId] = useState<string>("");
  const [sites, setSites] = useState<Site[]>([]);
  const [selectedSiteId, setSelectedSiteId] = useState<string>("");
  const [widgetKey, setWidgetKey] = useState<string>("");
  const [allowedDomains, setAllowedDomains] = useState<string>("");
  const [consentRequired, setConsentRequired] = useState(false);
  const [consentText, setConsentText] = useState(
    "This chat may be recorded and stored for follow-up. By continuing you agree."
  );
  const [retentionDays, setRetentionDays] = useState(90);

  const [voiceId, setVoiceId] = useState<string | null>(null);
  const [voiceProvider, setVoiceProvider] = useState<string | null>(null);
  const [llmEndpoint, setLlmEndpoint] = useState("");
  const [llmApiKey, setLlmApiKey] = useState(""); // local only; leave blank to keep existing
  const [model, setModel] = useState("");
  const [language, setLanguage] = useState("");
  const [industriesSelected, setIndustriesSelected] = useState<IndustryKey[]>([]);
  const [knowledgeItems, setKnowledgeItems] = useState<KnowledgeItem[]>([]);
  const [knowledgeUploading, setKnowledgeUploading] = useState(false);
  const [knowledgeDragOver, setKnowledgeDragOver] = useState(false);
  const knowledgeFileInputRef = useRef<HTMLInputElement>(null);

  const [testInput, setTestInput] = useState("");
  const [testDebugRetrieval, setTestDebugRetrieval] = useState(false);
  const [testDebugChunks, setTestDebugChunks] = useState<
    { id: string; score: number; preview: string }[] | null
  >(null);
  const [collabModalOpen, setCollabModalOpen] = useState(false);
  const [collabEmail, setCollabEmail] = useState("");
  const [collabSuggestions, setCollabSuggestions] = useState<{ id: number; email: string; username: string }[]>([]);
  const [collabInviting, setCollabInviting] = useState(false);
  const [collaborators, setCollaborators] = useState<{ userId: number; email: string; username: string }[]>([]);
  const [origin, setOrigin] = useState("");
  const [testLog, setTestLog] = useState<Array<{ role: "user" | "assistant"; text: string }>>([
    { role: "assistant", text: "Pick or create an agent, then test it here." },
  ]);
  const [runtimeDiag, setRuntimeDiag] = useState<RuntimeDiagnostics | null>(null);

  const [buildingKeyInput, setBuildingKeyInput] = useState("");
  const [buildingWorldId, setBuildingWorldId] = useState<string | null>(null);
  const [buildingBuildingId, setBuildingBuildingId] = useState<string | null>(null);
  const [buildingLinkLoading, setBuildingLinkLoading] = useState(false);
  const [buildingKeyGenLoading, setBuildingKeyGenLoading] = useState(false);
  const [buildingKeyGenWorld, setBuildingKeyGenWorld] = useState("green-terrain");
  const [buildingKeyGenBuilding, setBuildingKeyGenBuilding] = useState("nexus-corporate-tower");
  const [buildingKeyGenerated, setBuildingKeyGenerated] = useState<string | null>(null);

  const selectedAgent = useMemo(() => agents.find((a) => a.id === selectedId) ?? null, [agents, selectedId]);

  const TROO_TOWN_BUILDINGS = [
    { id: "nexus-corporate-tower", name: "Nexus Corporate Tower" },
    { id: "meridian-tower", name: "Meridian Tower" },
    { id: "apex-tower", name: "Apex Tower" },
    { id: "troothhertz-tower", name: "TroothHertz Tower" },
  ];

  async function loadAgents() {
    const url = workspaceId
      ? `/api/app/agents?workspaceId=${encodeURIComponent(workspaceId)}`
      : "/api/app/agents";
    const r = await fetch(url, { credentials: "include" });
    const j = await r.json().catch(() => ({}));
    setAgents(j.items ?? []);
    if (!selectedId && (j.items?.[0]?.id ?? null)) setSelectedId(j.items[0].id);
  }

  async function loadAgent(id: string) {
    const r = await fetch(`/api/app/agents/${encodeURIComponent(id)}`, { credentials: "include" });
    const j = await r.json().catch(() => ({}));
    if (!j?.item) return;

    const item = j.item;
    setName(item.name ?? "");
    setDescription(item.description ?? "");
    setSystemPrompt(item.systemPrompt ?? "");
    setStatus((item.status ?? "draft") as "draft" | "active" | "paused");
    setAgentRuntimeType(
      resolveAgentRuntimeType({
        agentRuntimeType: typeof item.agentRuntimeType === "string" ? item.agentRuntimeType : null,
        name: item.name,
      })
    );

    const tools = item.toolsJson ?? {};
    setToolCrm(!!tools.crm);
    setToolTasks(!!tools.tasks);
    setToolAutomations(!!tools.automations);
    setToolSiteContext(!!tools.siteContext);

    setConsultantId(item.consultantId ?? "");
    setWidgetKey(item.widgetKey ?? "");
    setSelectedSiteId(item.siteId ?? "");
    setAllowedDomains(item.allowedDomains ?? "");
    setConsentRequired(!!item.consentRequired);
    setConsentText(item.consentText ?? "This chat may be recorded and stored for follow-up. By continuing you agree.");
    setRetentionDays([7, 30, 90, 365].includes(item.retentionDays) ? item.retentionDays : 90);
    setBuildingWorldId(item.buildingWorldId ?? null);
    setBuildingBuildingId(item.buildingBuildingId ?? null);
    setBuildingKeyInput("");
    setBuildingKeyGenerated(null);
    setVoiceId(item.voiceId ?? null);
    setVoiceProvider(item.voiceProvider ?? null);
    setLlmEndpoint(item.llmEndpoint ?? "");
    setLlmApiKey(""); // never display stored key
    setModel(item.model ?? "");
    setLanguage(item.language ?? "");
    setIndustriesSelected(parseIndustriesJson(item.industriesJson ?? null));
    setAgentAvatarImageUrl(item.avatarImageUrl ?? "");
    setAgentAvatarAltText(item.avatarAltText ?? "AI agent avatar");
    loadKnowledge(id);
  }

  async function uploadAgentAvatar(file: File) {
    if (!selectedId) {
      alert("Select an agent first.");
      return;
    }
    setAgentAvatarUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("altText", agentAvatarAltText.trim() || "AI agent avatar");
      const r = await fetch(`/api/app/agents/${encodeURIComponent(selectedId)}/avatar-profile`, {
        method: "POST",
        credentials: "include",
        body: form,
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.avatarImageUrl) {
        toast.error(j?.error ?? "Avatar upload failed");
        return;
      }
      setAgentAvatarImageUrl(j.avatarImageUrl);
      await loadAgents();
      toast.success("Agent avatar uploaded");
    } finally {
      setAgentAvatarUploading(false);
    }
  }

  async function loadKnowledge(agentId: string) {
    try {
      const r = await fetch(`/api/app/agents/${encodeURIComponent(agentId)}/knowledge`, {
        credentials: "include",
      });
      const j = await r.json().catch(() => ({}));
      setKnowledgeItems(j.items ?? []);
    } catch {
      setKnowledgeItems([]);
    }
  }

  function triggerKnowledgeBrowse() {
    if (!selectedId) {
      alert("Select an agent first.");
      return;
    }
    if (knowledgeUploading) return;
    knowledgeFileInputRef.current?.click();
  }

  function handleKnowledgeFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) uploadKnowledgePdf(f);
  }

  async function uploadKnowledgePdf(file: File) {
    if (!selectedId) {
      alert("Select an agent first.");
      return;
    }
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      alert("Only PDF files are accepted.");
      return;
    }
    setKnowledgeUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const r = await fetch(`/api/app/agents/${encodeURIComponent(selectedId)}/knowledge`, {
        method: "POST",
        credentials: "include",
        body: form,
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        alert(j?.error ?? "Upload failed.");
        return;
      }
      await loadKnowledge(selectedId);
    } finally {
      setKnowledgeUploading(false);
    }
  }

  async function removeKnowledgeItem(kid: string) {
    if (!selectedId) return;
    try {
      const r = await fetch(
        `/api/app/agents/${encodeURIComponent(selectedId)}/knowledge/${encodeURIComponent(kid)}`,
        { method: "DELETE", credentials: "include" }
      );
      if (r.ok) await loadKnowledge(selectedId);
    } catch {
      /* ignore */
    }
  }

  async function createAgentFromTemplate(tplId: string) {
    const tpl = TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;

    const r = await fetch("/api/app/agents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        name: tpl.name,
        description: tpl.description,
        systemPrompt: tpl.systemPrompt,
        status: "draft",
        workspaceId: workspaceId || null,
        toolsJson: { crm: true, tasks: true, automations: true, siteContext: true },
        avatarImageUrl: agentAvatarImageUrl.trim() || null,
        avatarAltText: agentAvatarAltText.trim() || null,
      }),
    });
    const j = await r.json().catch(() => ({}));
    if (j?.id) {
      await loadAgents();
      setSelectedId(j.id);
      setTab("prompt");
    }
  }

  async function saveAgent(opts?: { context?: "voice" | "general" }): Promise<boolean> {
    if (!selectedId) return false;

    const body: Record<string, unknown> = {
      name: name.trim(),
      description: description.trim(),
      systemPrompt,
      status,
      toolsJson: { crm: toolCrm, tasks: toolTasks, automations: toolAutomations, siteContext: toolSiteContext },
      consultantId: consultantId || null,
      voiceId: voiceId || null,
      voiceProvider: voiceProvider || null,
      workspaceId: workspaceId || null,
      llmEndpoint: llmEndpoint.trim() || null,
      model: model.trim() || null,
      language: language.trim() || null,
      industriesJson: industriesSelected.length > 0 ? stringifyIndustries(industriesSelected) : null,
      avatarImageUrl: agentAvatarImageUrl.trim() || null,
      avatarAltText: agentAvatarAltText.trim() || null,
      agentRuntimeType,
    };
    if (llmApiKey.trim()) body.llmApiKey = llmApiKey.trim();

    const r = await fetch(`/api/app/agents/${encodeURIComponent(selectedId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(body),
    });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      toast.error(j?.error ?? "Save failed. Try again.");
      return false;
    }
    await loadAgents();
    const voiceTab = opts?.context === "voice";
    if (voiceTab && voiceId && voiceProvider) {
      toast.success("Voice saved — this agent is set to use the selected voice for read-aloud and calls.");
    } else {
      toast.success("Saved. Your agent is stored in your account and will appear in the list.");
    }
    return true;
  }

  async function createBlankAgent() {
    const r = await fetch("/api/app/agents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        name: "New Agent",
        description: "",
        systemPrompt: "You are a helpful assistant.",
        status: "draft",
        workspaceId: workspaceId || null,
        toolsJson: { crm: true, tasks: true, automations: false, siteContext: true },
        avatarImageUrl: agentAvatarImageUrl.trim() || null,
        avatarAltText: agentAvatarAltText.trim() || null,
      }),
    });
    const j = await r.json().catch(() => ({}));
    if (j?.id) {
      await loadAgents();
      setSelectedId(j.id);
      setTab("prompt");
    }
  }

  async function deleteAgent() {
    if (!selectedId) return;
    const ok = confirm("Delete this agent? This cannot be undone.");
    if (!ok) return;

    await fetch(`/api/app/agents/${encodeURIComponent(selectedId)}`, {
      method: "DELETE",
      credentials: "include",
    });
    setSelectedId(null);
    setName("");
    setDescription("");
    setSystemPrompt("");
    setAgentAvatarImageUrl("");
    setAgentAvatarAltText("AI agent avatar");
    setWidgetKey("");
    setSelectedSiteId("");
    setLlmEndpoint("");
    setLlmApiKey("");
    setModel("");
    setAgentRuntimeType("general");
    await loadAgents();
  }

  async function loadSitesForConsultant(cid: string) {
    if (!cid) {
      setSites([]);
      return;
    }
    const r = await fetch(
      `/api/app/consultant-sites?consultantId=${encodeURIComponent(cid)}`,
      { credentials: "include" }
    );
    const j = await r.json().catch(() => ({}));
    setSites(j.items ?? j.sites ?? []);
  }

  async function bindToSite() {
    if (!selectedId) return;
    if (!selectedSiteId) {
      alert("Select a site first.");
      return;
    }
    const domains = allowedDomains
      .split(",")
      .map((d) => d.trim())
      .filter(Boolean);
    const r = await fetch(`/api/app/agents/${encodeURIComponent(selectedId)}/bind-site`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        siteId: selectedSiteId,
        allowedDomains: domains,
        consentRequired,
        consentText: consentText.trim() || null,
        retentionDays: retentionDays,
      }),
    });
    const j = await r.json().catch(() => ({}));
    if (j?.widgetKey) setWidgetKey(j.widgetKey);
  }

  async function generateBuildingApiKey() {
    if (buildingKeyGenLoading) return;
    setBuildingKeyGenLoading(true);
    setBuildingKeyGenerated(null);
    try {
      const r = await fetch(
        `/api/worlds/${encodeURIComponent(buildingKeyGenWorld)}/buildings/${encodeURIComponent(buildingKeyGenBuilding)}/api-key`,
        { method: "POST", credentials: "include" }
      );
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast.error(j?.error ?? "Failed to generate API key");
        return;
      }
      const key = j.apiKey;
      setBuildingKeyGenerated(key);
      setBuildingKeyInput(key);
      await navigator.clipboard.writeText(key);
      toast.success("API key copied to clipboard");
    } catch {
      toast.error("Failed to generate API key");
    } finally {
      setBuildingKeyGenLoading(false);
    }
  }

  async function bindToBuilding() {
    const key = buildingKeyInput.trim();
    if (!key || !selectedId || buildingLinkLoading) return;
    setBuildingLinkLoading(true);
    try {
      const r = await fetch(`/api/app/agents/${encodeURIComponent(selectedId)}/bind-building`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ apiKey: key }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast.error(j?.error ?? "Failed to link agent");
        return;
      }
      setBuildingWorldId(j.worldId ?? null);
      setBuildingBuildingId(j.buildingId ?? null);
      toast.success("Agent linked to building");
    } catch {
      toast.error("Failed to link agent");
    } finally {
      setBuildingLinkLoading(false);
    }
  }

  async function sendTest() {
    const text = testInput.trim();
    if (!text || !selectedId) return;

    const historyForRequest = testLog.map((m) => ({
      role: m.role,
      content: m.text,
    }));
    setTestLog((l) => [...l, { role: "user", text }]);
    setTestInput("");
    setTestDebugChunks(null);

    try {
      const r = await fetch(`/api/app/agents/${encodeURIComponent(selectedId)}/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          message: text,
          debugRetrieval: testDebugRetrieval,
          history: historyForRequest,
        }),
      });
      const j = await r.json().catch(() => ({}));
      const reply = j?.reply ?? "No response. Is the LLM configured?";
      setTestLog((l) => [...l, { role: "assistant", text: reply }]);
      if (testDebugRetrieval && Array.isArray(j?.debug?.selectedChunks)) {
        setTestDebugChunks(j.debug.selectedChunks);
      }
    } catch {
      setTestLog((l) => [...l, { role: "assistant", text: "Request failed. Check connection." }]);
    }
  }

  useEffect(() => {
    if (typeof window !== "undefined") setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    const refresh = () => setWorkspaceId(loadWorkspaceFromBinding());
    refresh();
    const onStorage = (e: StorageEvent) => {
      if (e.key === BINDING_KEY) refresh();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("smart_trust_platform_binding_updated", refresh);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("smart_trust_platform_binding_updated", refresh);
    };
  }, []);

  const agentFromUrl = searchParams?.get("agent")?.trim();
  useEffect(() => {
    if (agentFromUrl) setSelectedId(agentFromUrl);
  }, [agentFromUrl]);

  useEffect(() => {
    if (searchParams?.get("google_connected") === "1") {
      setTab("capabilities");
    }
  }, [searchParams]);

  useEffect(() => {
    const t = searchParams?.get("tab");
    if (t === "knowledge") setTab("knowledge");
  }, [searchParams]);

  useEffect(() => {
    loadAgents();
    fetch("/api/app/me", { credentials: "include" })
      .then((r) => r.json())
      .then((j) => {
        if (typeof j?.userId === "number") setConsultantId(String(j.userId));
      })
      .catch(() => {});
  }, [workspaceId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setPlatformNpcsLoading(true);
      try {
        const r = await fetch("/api/npc/list", { credentials: "include" });
        const j = await r.json().catch(() => ({}));
        if (cancelled) return;
        const raw: PlatformNpcListItem[] = Array.isArray(j.npcs) ? j.npcs : [];
        raw.sort((a, b) => (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" }));
        setPlatformNpcs(raw);
      } catch {
        if (!cancelled) setPlatformNpcs([]);
      } finally {
        if (!cancelled) setPlatformNpcsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (selectedId) loadAgent(selectedId);
  }, [selectedId]);

  useEffect(() => {
    if (!selectedId) {
      setRuntimeDiag(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch(
          `/api/app/agents/${encodeURIComponent(selectedId)}/runtime-diagnostics`,
          { credentials: "include" }
        );
        const j = (await r.json().catch(() => null)) as RuntimeDiagnostics | { error?: string } | null;
        if (cancelled) return;
        if (!j || typeof j !== "object" || "error" in j) {
          setRuntimeDiag(null);
          return;
        }
        setRuntimeDiag(j as RuntimeDiagnostics);
      } catch {
        if (!cancelled) setRuntimeDiag(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  async function loadCollaborators() {
    if (!selectedId) return;
    try {
      const r = await fetch(`/api/app/agents/${encodeURIComponent(selectedId)}/collaborators`, {
        credentials: "include",
      });
      const j = await r.json().catch(() => ({}));
      setCollaborators(j.collaborators?.map((c: { userId: number; email: string; username: string }) => ({ userId: c.userId, email: c.email, username: c.username })) ?? []);
    } catch {
      setCollaborators([]);
    }
  }

  useEffect(() => {
    if (selectedId && collabModalOpen) loadCollaborators();
  }, [selectedId, collabModalOpen]);

  const searchEligibleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  function searchEligibleCollaborators(q: string) {
    if (q.length < 2) {
      setCollabSuggestions([]);
      return;
    }
    if (searchEligibleRef.current) clearTimeout(searchEligibleRef.current);
    searchEligibleRef.current = setTimeout(async () => {
      try {
        const r = await fetch(`/api/app/agents/eligible-collaborators?q=${encodeURIComponent(q)}`, {
          credentials: "include",
        });
        const j = await r.json().catch(() => ({}));
        setCollabSuggestions(j.users ?? []);
      } catch {
        setCollabSuggestions([]);
      }
      searchEligibleRef.current = null;
    }, 300);
  }

  async function inviteCollaborator(email: string) {
    if (!selectedId || !email.trim()) return;
    setCollabInviting(true);
    try {
      const r = await fetch(`/api/app/agents/${encodeURIComponent(selectedId)}/collaborators`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email: email.trim() }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast.error(j?.error ?? "Invite failed");
        return;
      }
      toast.success(`${email} is now a collaborator. They share the same workspace ID on this agent.`);
      setCollabEmail("");
      setCollabSuggestions([]);
      loadCollaborators();
    } finally {
      setCollabInviting(false);
    }
  }

  useEffect(() => {
    loadSitesForConsultant(consultantId);
  }, [consultantId]);

  return (
    <div className="studio-glass min-h-screen bg-[#030812] text-white">
      <style>{`
        .studio-glass .studio-stage { border:1px solid rgba(103,232,249,.24); border-radius:18px; overflow:hidden; background:linear-gradient(135deg,rgba(125,211,252,.13),rgba(7,16,35,.65) 50%,rgba(139,92,246,.12)); backdrop-filter:blur(20px) saturate(145%); box-shadow:inset 0 1px 0 rgba(224,242,254,.22),0 8px 24px rgba(0,0,0,.25); }
        .studio-glass .studio-stage { border-color:rgba(34,211,238,.68); transition:border-color .2s,box-shadow .2s; }
        .studio-glass .studio-stage:hover, .studio-glass .studio-stage:focus-within { border-color:#67e8f9; box-shadow:0 0 20px #22d3ee66,inset 0 0 12px #22d3ee22; }
        .studio-glass .character-studio article { max-width:none; border-color:#22d3ee; box-shadow:0 0 18px #22d3ee44,inset 0 0 24px #22d3ee18; }
        .studio-glass .character-studio article > div:first-of-type { background:radial-gradient(ellipse at 50% 65%,#155e75 0%,#081b30 42%,#020617 80%); box-shadow:inset 0 0 28px #22d3ee25,0 0 14px #22d3ee44; }
        .studio-glass .studio-disclosure { border:1px solid #22d3ee66; }
        .studio-glass .studio-disclosure:hover { border-color:#67e8f9; box-shadow:0 0 16px #22d3ee44; }
        .studio-glass .character-studio article > div:first-of-type { border-color:#67e8f9; }
        .studio-glass .character-studio article > div:first-of-type > .aspect-\\[3\\/4\\] { aspect-ratio:auto; height:clamp(420px,60vh,680px); max-height:none; }
        .studio-glass .studio-stage-open { border-color:rgba(103,232,249,.75); box-shadow:0 0 22px rgba(34,211,238,.16),inset 0 1px 0 rgba(224,242,254,.3); }
        .studio-glass .studio-stage-trigger { display:flex; width:100%; min-height:64px; align-items:center; gap:12px; padding:12px 16px; font-size:15px; font-weight:600; color:#e0faff; }
        .studio-glass .studio-stage-number { font-size:20px; font-weight:300; color:#67e8f9; font-variant-numeric:tabular-nums; }
        .studio-glass .studio-stage-icon { font-size:20px; color:#a5f3fc; }
        .studio-glass .studio-disclosure > summary { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:12px; cursor:pointer; list-style:none; color:#d7faff; font-size:13px; font-weight:600; }
        .studio-glass summary::-webkit-details-marker { display:none; }
        .studio-glass details[open] > summary svg { transform:rotate(180deg); }
        .studio-glass .studio-disclosure { border-radius:16px; background:linear-gradient(145deg,rgba(125,211,252,.12),rgba(15,23,42,.25) 48%,rgba(139,92,246,.09)); box-shadow:inset 0 1px 0 rgba(224,242,254,.2),0 12px 32px rgba(0,0,0,.22); backdrop-filter:blur(18px) saturate(135%); }
        .studio-glass button:not(:disabled), .studio-glass a, .studio-glass summary { transition:box-shadow .25s,border-color .25s,background-color .25s; }
        .studio-glass button:not(:disabled):hover,.studio-glass a:hover,.studio-glass summary:hover { animation:studio-neon 1.5s ease-in-out infinite alternate; }
        .studio-glass :is(button,a,summary,select,input,textarea):focus-visible { outline:2px solid #a5f3fc; outline-offset:2px; }
        @keyframes studio-neon { from {box-shadow:0 0 8px #22d3ee55,inset 0 0 8px #22d3ee22} to {box-shadow:0 0 18px #22d3ee88,0 0 28px #8b5cf644,inset 0 0 12px #a78bfa33} }
        .studio-glass .studio-stage,.studio-glass .studio-disclosure {background:linear-gradient(135deg,rgba(125,211,252,.07),rgba(3,12,24,.18));backdrop-filter:blur(2px) saturate(115%);}
        .studio-glass .character-studio,.studio-glass .character-studio article,.studio-glass .character-studio article > div:first-of-type {background:linear-gradient(145deg,rgba(103,232,249,.055),rgba(3,12,24,.12));backdrop-filter:none;}
        .studio-glass .character-studio article > div:last-of-type {background:rgba(3,12,24,.15);}
        .studio-glass .agency-viewport-layout {display:grid;grid-template-columns:minmax(0,1fr);gap:12px;padding:10px;}
        .studio-glass .agency-control-rail {grid-row:2;}
        .studio-glass .agency-viewport-layout {display:block;padding:0;}
        .studio-glass .agency-glass-panel {border:1px solid #67e8f980;border-radius:12px;background:linear-gradient(145deg,#67e8f90b,#03101c26);box-shadow:inset 0 1px 0 #e0faff40,0 0 10px #22d3ee20;overflow:hidden;}
        .studio-glass .agency-glass-panel > summary {cursor:pointer;padding:12px;color:#d7faff;font-weight:600;font-size:13px;list-style:none;display:flex;justify-content:space-between;}
        .studio-glass .agency-glass-panel > summary::after {content:"+";color:#67e8f9;}
        .studio-glass .agency-glass-panel[open] > summary::after {content:"−";}
        .studio-glass .agency-glass-panel > section,.studio-glass .agency-glass-panel > div {border:0;padding:10px;}
        .studio-glass .agency-left-content button,.studio-glass .agency-control-rail button,.studio-glass .character-studio button {min-height:36px;border:1px solid #67e8f980;border-radius:8px;padding:6px 10px;background:linear-gradient(145deg,#67e8f91a,#07152526);color:#d7faff;box-shadow:inset 0 1px 0 #e0faff38;transition:box-shadow .2s,background .2s;}
        .studio-glass .agency-control-rail button[aria-pressed="true"],.studio-glass .character-studio button[aria-pressed="true"] {border-color:#a5f3fc;background:#22d3ee33;box-shadow:0 0 12px #22d3ee88,inset 0 0 10px #67e8f955;}
        .studio-glass .character-studio button:disabled {opacity:.4;}
        .studio-glass .character-studio select,.studio-glass .character-studio input:not([type=range]) {background:#03101c40;border:1px solid #67e8f955;border-radius:8px;color:#e0faff;max-width:100%;}
        @media(prefers-reduced-motion:reduce){.studio-glass *{animation:none!important;transition:none!important}}
      `}</style>
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute inset-0 bg-cover bg-center bg-no-repeat" style={{ backgroundImage: "url('/ai-agency-background.png')" }} />
        <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(3,8,18,.60), rgba(3,8,18,.38) 48%, rgba(3,8,18,.72))" }} />
      </div>

      <div className="relative mx-auto max-w-[1400px] px-4 py-6">
        <div className="mb-4">
          <ActiveClientIndicator compact />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-cyan-200/50 p-5 backdrop-blur-xl backdrop-saturate-150" style={{ background: "linear-gradient(135deg, rgba(186,230,253,.20), rgba(8,47,73,.38) 45%, rgba(15,23,42,.45))", boxShadow: "inset 0 1px 0 rgba(224,242,254,.55), inset 0 0 22px rgba(125,211,252,.08), 0 0 24px rgba(34,211,238,.20), 0 12px 32px rgba(0,0,0,.24)" }}>
          <div>
            <p className="mb-2 text-xs font-medium tracking-[0.25em] text-cyan-300">HERO FACTORY / CREATION SYSTEM</p>
            <h1 className="text-3xl font-semibold tracking-tight text-cyan-50">AI Agent Studio</h1>
            <p className="mt-1 text-sm text-white/90">
              Private-by-default agent builder • assign to your sites • deploy a widget
            </p>
            {workspaceId ? (
              <p className="mt-1 text-xs text-cyan-300/80">
                Workspace: {workspaceId.slice(0, 8)}…{workspaceId.slice(-4)}
              </p>
            ) : (
              <p className="mt-1 text-xs text-amber-300/80">
                Select a workspace (open a trust from Trust Records) to create agents for that workspace.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/app/agents/overview"
              className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm hover:bg-white/10"
            >
              <Bot className="h-4 w-4" />
              NPC overview
            </Link>
            <Link
              href="/app/agents/mapping"
              className="flex items-center gap-2 rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-4 py-2 text-sm hover:bg-cyan-500/15"
            >
              <Map className="h-4 w-4" />
              Mapping
            </Link>
            <button
              onClick={createBlankAgent}
              className="rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-4 py-2 text-sm hover:bg-cyan-500/15"
            >
              + New Agent
            </button>
            <button
              onClick={() => setCollabModalOpen(true)}
              disabled={!selectedId}
              className="rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-4 py-2 text-sm hover:bg-cyan-500/15 disabled:opacity-50 flex items-center gap-2"
            >
              <Users className="h-4 w-4" />
              Collaborate
            </button>
            <button
              type="button"
              onClick={() => void saveAgent({ context: "general" })}
              disabled={!selectedId}
              className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-black hover:bg-white/90 disabled:opacity-50"
            >
              Save
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-12 items-start gap-3">
          <div className="col-span-12 space-y-3 lg:col-span-2">
            <div className="rounded-2xl border border-cyan-300/20 bg-slate-950/75 backdrop-blur-md mb-4"><details className="studio-disclosure"><summary>Platform NPCs<ChevronDown className="h-4 w-4" /></summary>
              <div className="flex items-center justify-between border-b border-white/10 p-3">
                <div className="text-sm font-semibold">Platform NPCs</div>
                <span className="text-[10px] text-white/40">oasis / Troo / trust</span>
              </div>
              <p className="px-3 pt-2 text-[11px] text-white/50">
                MAANIA, Jarva, Eleanor, and the full seeded roster. Chat here; manage in{" "}
                <Link href="/admin/npc" className="text-cyan-300/90 hover:underline">
                  Admin → NPC
                </Link>
                .
              </p>
              <div className="max-h-[280px] overflow-auto">
                {platformNpcsLoading ? (
                  <div className="p-4 text-sm text-white/50">Loading NPCs…</div>
                ) : platformNpcs.length === 0 ? (
                  <div className="p-4 text-sm text-white/50">No platform NPCs (check database / API).</div>
                ) : (
                  platformNpcs.map((npc) => {
                    const key = publicNpcKey(npc);
                    if (!key) return null;
                    return (
                      <div
                        key={key}
                        className="border-b border-white/5 px-3 py-2.5 last:border-b-0 flex items-start justify-between gap-2"
                      >
                        <div className="min-w-0 flex items-start gap-2">
                          <span className="text-xl shrink-0">{npc.avatarEmoji || "🤖"}</span>
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium">{npc.name}</div>
                            <div className="truncate text-[11px] text-white/45">{npc.title || npc.role}</div>
                          </div>
                        </div>
                        <div className="flex flex-col gap-1 shrink-0">
                          <Link
                            href={`/oasis-npc?npcId=${encodeURIComponent(key)}`}
                            className="inline-flex items-center justify-center gap-1 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-2 py-1 text-[11px] hover:bg-cyan-500/15"
                          >
                            <MessageSquare className="h-3 w-3" />
                            Chat
                          </Link>
                          {key === "trust-advisor" && (
                            <Link
                              href="/admin/npc/knowledge?npcId=trust-advisor"
                              className="inline-flex items-center justify-center gap-1 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-2 py-1 text-[11px] hover:bg-emerald-500/15"
                            >
                              <BookOpen className="h-3 w-3" />
                              Knowledge / PDFs
                            </Link>
                          )}
                          <Link
                            href={`/admin/npc?npcId=${encodeURIComponent(key)}`}
                            className="inline-flex items-center justify-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-[11px] hover:bg-white/10"
                          >
                            <Settings2 className="h-3 w-3" />
                            Admin
                          </Link>
                          <Link
                            href={`/admin/npc/analytics?npcId=${encodeURIComponent(key)}`}
                            className="inline-flex items-center justify-center gap-1 rounded-lg border border-orange-400/25 bg-orange-500/10 px-2 py-1 text-[11px] hover:bg-orange-500/15"
                          >
                            <BarChart3 className="h-3 w-3" />
                            Sessions
                          </Link>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </details></div>

            <div className="rounded-2xl border border-cyan-300/20 bg-slate-950/75 backdrop-blur-md"><details className="studio-disclosure"><summary>Your Agents<ChevronDown className="h-4 w-4" /></summary>
              <div className="flex items-center justify-between border-b border-white/10 p-3">
                <div className="text-sm font-semibold">Your Agents</div>
                <button onClick={loadAgents} className="text-xs text-white/60 hover:text-white">
                  Refresh
                </button>
              </div>

              <div className="max-h-[380px] overflow-auto">
                {agents.map((a) => (
                  <button
                    key={a.id}
                    onClick={() => setSelectedId(a.id)}
                    className={cx(
                      "w-full border-b border-white/5 px-3 py-3 text-left hover:bg-white/5",
                      selectedId === a.id && "bg-white/7"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex items-center gap-2">
                        <div className="h-8 w-8 overflow-hidden rounded-full border border-violet-400/45 bg-slate-900/80 shrink-0">
                          {a.avatarImageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={a.avatarImageUrl} alt={a.avatarAltText || `${a.name} avatar`} className="h-full w-full object-cover" />
                          ) : (
                            <div className="grid h-full w-full place-items-center text-[10px] font-semibold text-violet-200">AI</div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold">{a.name}</div>
                          <div className="truncate text-xs text-white/50">
                            {a.description ?? "—"}
                          </div>
                        </div>
                      </div>
                      <span className="rounded-full border border-white/15 bg-black/30 px-2 py-1 text-[10px] text-white/70">
                        {(a.status ?? "draft").toUpperCase()}
                      </span>
                    </div>
                  </button>
                ))}
                {agents.length === 0 ? (
                  <div className="p-4 text-sm text-white/60">No agents yet.</div>
                ) : null}
              </div>

              <div className="space-y-2 border-t border-white/10 p-3">
                <div className="text-xs font-semibold text-cyan-100">Add TROO VERSE characters</div>
                {workspaceId&&<p className="text-xs text-white/60">Open your personal Studio to add these characters.</p>}
                {TROO_STUDIO_CHARACTERS.filter(c=>!agents.some(a=>trooStudioCharacter(a.name)===c)).map(c=><button type="button" key={c.name} disabled={!!addingTroo||!!workspaceId} onClick={()=>void addTrooCharacter(c)} className="w-full rounded-lg border border-yellow-300/70 bg-yellow-400 px-3 py-2 text-left text-xs font-bold text-black hover:bg-yellow-300 disabled:opacity-50">{addingTroo===c.name?"Adding "+c.name+"…":"Add "+c.name}</button>)}
              </div>
              <div className="p-3">
                <button
                  onClick={deleteAgent}
                  disabled={!selectedId}
                  className="w-full rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm hover:bg-red-500/15 disabled:opacity-50"
                >
                  Delete Agent
                </button>
              </div>
            </details></div>

            <div className="mt-4 rounded-2xl border border-cyan-300/20 bg-slate-950/75 backdrop-blur-md"><details className="studio-disclosure"><summary>Templates<ChevronDown className="h-4 w-4" /></summary>
              <div className="border-b border-white/10 p-3 text-sm font-semibold">
                Templates
              </div>
              <div className="space-y-2 p-3">
                {TEMPLATES.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => createAgentFromTemplate(t.id)}
                    className="w-full rounded-xl border border-cyan-400/25 bg-cyan-500/5 p-3 text-left transition-colors hover:border-cyan-300/70 hover:bg-cyan-500/15"
                  >
                    <div className="text-sm font-semibold">{t.name}</div>
                    <div className="mt-1 text-xs text-white/60">{t.description}</div>
                  </button>
                ))}
              </div>
            </details></div>
          <div id="agency-left-controls" className="space-y-3 min-w-0"/>
</div>

          <div className="col-span-12 min-w-0 lg:col-span-5"><AgentCharacterDraft key={selectedId || "new-agent"} agentId={selectedId || ""} preset={trooStudioCharacter(selectedAgent?.name??"")} avatarUrl={agentAvatarImageUrl || ""} agentName={name} agentDescription={description} agentStatus={status} /></div>
          <div className="col-span-12 min-w-0 lg:col-span-5 space-y-3">
            <section className={cx("studio-stage", tab === "prompt" && "studio-stage-open")}>
              <button type="button" className="studio-stage-trigger" aria-expanded={tab === "prompt"} aria-controls="stage-prompt" onClick={() => setTab(tab === "prompt" ? null : "prompt")}>
                <span className="studio-stage-number">01</span><span aria-hidden="true" className="studio-stage-icon">◎</span><span className="flex-1 text-left">Identity & prompt</span><ChevronDown className={cx("h-5 w-5 transition-transform", tab === "prompt" && "rotate-180")} />
              </button>
              {tab === "prompt" ? <div id="stage-prompt" className="grid gap-3 border-t border-cyan-200/15 p-4">
                  <div className="ml-auto flex items-center gap-2">
                    <select
                      value={status}
                      onChange={(e) =>
                        setStatus(e.target.value as "draft" | "active" | "paused")
                      }
                      className="rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none"
                    >
                      <option value="draft">Draft</option>
                      <option value="active">Active</option>
                      <option value="paused">Paused</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-white/60">Name</label>
                    <input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none"
                      placeholder="Agent name"
                    />
                  </div>

                  <div>
                    <label className="text-xs text-white/60">Description</label>
                    <input
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none"
                      placeholder="What does this agent do?"
                    />
                  </div>

                  <div>
                    <label className="text-xs text-white/60">Runtime type</label>
                    <select
                      value={agentRuntimeType}
                      onChange={(e) => setAgentRuntimeType(e.target.value as AgentRuntimeType)}
                      className="mt-1 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none"
                    >
                      {AGENT_RUNTIME_TYPES.map((rt) => (
                        <option key={rt} value={rt}>
                          {RUNTIME_TYPE_LABELS[rt]}
                        </option>
                      ))}
                    </select>
                    <div className="mt-1 text-[10px] text-white/45">
                      Executive administration prepends a dedicated system prompt (e.g. SKIPPER). Receptionist behavior
                      only applies when this is set to Receptionist.
                    </div>
                  </div>

                  <div className="rounded-xl border border-white/10 bg-black/20 p-3">
                    <label className="text-xs text-white/60">Agent Avatar (bubble image)</label>
                    <div className="mt-2 flex items-center gap-3">
                      <div className="h-12 w-12 overflow-hidden rounded-full border border-violet-400/45 bg-slate-900/80">
                        {agentAvatarImageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={agentAvatarImageUrl} alt={agentAvatarAltText || "agent avatar"} className="h-full w-full object-cover" />
                        ) : (
                          <div className="grid h-full w-full place-items-center text-[11px] font-semibold text-violet-200">AI</div>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <input
                          value={agentAvatarAltText}
                          onChange={(e) => setAgentAvatarAltText(e.target.value)}
                          className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs outline-none"
                          placeholder="Avatar alt text"
                        />
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          disabled={!selectedId || agentAvatarUploading}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.currentTarget.value = "";
                            if (f) void uploadAgentAvatar(f);
                          }}
                          className="mt-2 block text-xs text-white/60"
                        />
                      </div>
                    </div>
                  </div>

                  

                    <div>
                      <div className="mb-4">
                        <label className="text-xs text-white/60">Response Language</label>
                        <select
                          value={language}
                          onChange={(e) => setLanguage(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none"
                        >
                          {COMMON_LANGUAGES.map((l) => (
                            <option key={l.value || "default"} value={l.value}>
                              {l.label}
                            </option>
                          ))}
                        </select>
                        <p className="mt-1 text-xs text-white/50">
                          When set, the agent will speak and respond exclusively in this language.
                        </p>
                      </div>
                      <label className="text-xs text-white/60">System Prompt</label>
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setKnowledgeDragOver(true);
                        }}
                        onDragLeave={(e) => {
                          e.preventDefault();
                          setKnowledgeDragOver(false);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setKnowledgeDragOver(false);
                          if (!selectedId) {
                            alert("Select an agent first.");
                            return;
                          }
                          const files = Array.from(e.dataTransfer?.files ?? []);
                          const pdf = files.find((f) => f.name.toLowerCase().endsWith(".pdf"));
                          if (pdf) uploadKnowledgePdf(pdf);
                          else if (files.length) alert("Only PDF files are accepted.");
                        }}
                        className={cx(
                          "mt-1 rounded-xl border-2 border-dashed px-3 py-2 transition-colors",
                          knowledgeDragOver
                            ? "border-cyan-400/60 bg-cyan-500/10"
                            : "border-white/15 bg-black/20"
                        )}
                      >
                        <textarea
                          value={systemPrompt}
                          onChange={(e) => setSystemPrompt(e.target.value)}
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setKnowledgeDragOver(true);
                          }}
                          onDragLeave={(e) => {
                            e.preventDefault();
                            setKnowledgeDragOver(false);
                          }}
                          rows={12}
                          className="w-full resize-none border-none bg-transparent px-0 py-0 text-sm outline-none"
                          placeholder="Define the agent's role, rules, style, and workflow."
                        />
                        <div className="mt-2 flex items-center gap-2 border-t border-white/10 pt-2">
                          <span className="text-xs text-white/50">
                            Drop PDFs here or{" "}
                            <button
                              type="button"
                              onClick={triggerKnowledgeBrowse}
                              disabled={knowledgeUploading}
                              className="cursor-pointer text-cyan-400 hover:text-cyan-300 underline disabled:opacity-50"
                            >
                              browse
                            </button>
                            <input
                              ref={knowledgeFileInputRef}
                              type="file"
                              accept=".pdf,application/pdf"
                              className="sr-only"
                              tabIndex={-1}
                              aria-hidden
                              onChange={handleKnowledgeFileChange}
                            />
                            {" "}to add reference documents. Text is extracted and used as context.
                          </span>
                          {knowledgeUploading && (
                            <span className="text-xs text-cyan-400">Uploading…</span>
                          )}
                        </div>
                      </div>
                      <div className="mt-4 rounded-xl border border-white/10 bg-black/20 p-4 space-y-3">
                        <div className="text-sm font-medium text-white/90">Custom API (optional)</div>
                        <div className="text-xs text-white/50">
                          Connect your own LLM endpoint (OpenAI-compatible). Leave blank to use the platform default.
                        </div>
                        <div>
                          <label className="text-xs text-white/60">Endpoint URL</label>
                          <input
                            type="url"
                            value={llmEndpoint}
                            onChange={(e) => setLlmEndpoint(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none"
                            placeholder="https://api.openai.com/v1/chat/completions"
                          />
                        </div>
                        <div>
                          <label className="text-xs text-white/60">API Key</label>
                          <input
                            type="password"
                            value={llmApiKey}
                            onChange={(e) => setLlmApiKey(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none"
                            placeholder="Leave blank to keep existing key"
                            autoComplete="new-password"
                          />
                        </div>
                        <div>
                          <label className="text-xs text-white/60">Model (optional)</label>
                          <input
                            type="text"
                            value={model}
                            onChange={(e) => setModel(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none"
                            placeholder="e.g. gpt-4o-mini"
                          />
                        </div>
                      </div>
                      {knowledgeItems.length > 0 && (
                        <div className="mt-2">
                          <div className="text-xs text-white/50 mb-1">Reference documents</div>
                          <div className="flex flex-wrap gap-2">
                            {knowledgeItems.map((k) => (
                              <span
                                key={k.id}
                                className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-black/30 px-2 py-1 text-xs"
                              >
                                <span className="text-white/80 truncate max-w-[140px]">
                                  {k.displayName ?? k.id.slice(0, 8)}
                                </span>
                                <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" strokeWidth={2.5} aria-label="Added" />
                                <button
                                  type="button"
                                  onClick={() => removeKnowledgeItem(k.id)}
                                  className="text-red-400 hover:text-red-300"
                                  aria-label="Remove"
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                      <div className="mt-2 text-xs text-white/50">
                        Tip: Keep it procedural. Tell it what to collect, what to avoid,
                        and what &quot;done&quot; looks like.
                      </div>
                    </div>
              </div> : null}
            </section>
            <section className={cx("studio-stage", tab === "industry" && "studio-stage-open")}>
              <button type="button" className="studio-stage-trigger" aria-expanded={tab === "industry"} aria-controls="stage-industry" onClick={() => setTab(tab === "industry" ? null : "industry")}>
                <span className="studio-stage-number">02</span><span aria-hidden="true" className="studio-stage-icon">◇</span><span className="flex-1 text-left">Industry</span><ChevronDown className={cx("h-5 w-5 transition-transform", tab === "industry" && "rotate-180")} />
              </button>
              {tab === "industry" ? <div id="stage-industry" className="grid gap-3 border-t border-cyan-200/15 p-4">
                    <div className="rounded-xl border border-white/10 bg-black/20 p-4">
                      <div className="flex items-center gap-2 mb-4">
                        <MapPin className="h-5 w-5 text-cyan-400" />
                        <div>
                          <div className="text-sm font-semibold">Industry Mapper</div>
                          <div className="text-xs text-white/60">
                            Map this agent to industries. Improves responses with vertical-specific context.
                          </div>
                        </div>
                      </div>
                      {industriesSelected.length > 0 && (
                        <div className="flex flex-wrap gap-2 mb-4">
                          {industriesSelected.map((key) => {
                            const opt = INDUSTRY_MAPPER_GROUPS.flatMap((g) => g.industries).find((i) => i.value === key);
                            return (
                              <span
                                key={key}
                                className="inline-flex items-center gap-1 rounded-full border border-cyan-400/40 bg-cyan-500/20 px-3 py-1 text-xs"
                              >
                                {opt?.label ?? key}
                                <button
                                  type="button"
                                  onClick={() => setIndustriesSelected((prev) => prev.filter((k) => k !== key))}
                                  className="text-cyan-300 hover:text-white"
                                  aria-label="Remove"
                                >
                                  ×
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      )}
                      <div className="space-y-4 max-h-[400px] overflow-y-auto pr-2">
                        {INDUSTRY_MAPPER_GROUPS.map((group) => (
                          <div key={group.id}>
                            <div className="text-xs font-medium text-white/70 uppercase tracking-wider mb-2">
                              {group.label}
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                              {group.industries.map((ind) => {
                                const isSelected = industriesSelected.includes(ind.value);
                                return (
                                  <button
                                    key={ind.value}
                                    type="button"
                                    onClick={() => {
                                      setIndustriesSelected((prev) =>
                                        isSelected
                                          ? prev.filter((k) => k !== ind.value)
                                          : [...prev, ind.value]
                                      );
                                    }}
                                    className={cx(
                                      "rounded-lg border px-3 py-2.5 text-left text-sm transition-all",
                                      isSelected
                                        ? "border-cyan-400/60 bg-cyan-500/20 text-white"
                                        : "border-white/15 bg-black/30 text-white/90 hover:border-white/25 hover:bg-white/5"
                                    )}
                                  >
                                    {ind.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                      <p className="mt-3 text-xs text-white/50">
                        Selected industries will be saved with the agent and can inform system prompts.
                      </p>
                    </div>
              </div> : null}
            </section>
            <section className={cx("studio-stage", tab === "voice" && "studio-stage-open")}>
              <button type="button" className="studio-stage-trigger" aria-expanded={tab === "voice"} aria-controls="stage-voice" onClick={() => setTab(tab === "voice" ? null : "voice")}>
                <span className="studio-stage-number">03</span><span aria-hidden="true" className="studio-stage-icon">◉</span><span className="flex-1 text-left">Voice</span><ChevronDown className={cx("h-5 w-5 transition-transform", tab === "voice" && "rotate-180")} />
              </button>
              {tab === "voice" ? <div id="stage-voice" className="grid gap-3 border-t border-cyan-200/15 p-4">
                    <VoiceTab
                      selectedVoiceId={voiceId}
                      selectedVoiceProvider={voiceProvider}
                      agentDisplayName={selectedAgent?.name ?? null}
                      onSelect={(id, provider) => {
                        setVoiceId(id);
                        setVoiceProvider(provider);
                      }}
                      onSave={async () => {
                        if (voiceId && voiceProvider && selectedId) {
                          return saveAgent({ context: "voice" });
                        }
                        return false;
                      }}
                      hasSelection={!!voiceId}
                    />
              </div> : null}
            </section>
            <section className={cx("studio-stage", tab === "knowledge" && "studio-stage-open")}>
              <button type="button" className="studio-stage-trigger" aria-expanded={tab === "knowledge"} aria-controls="stage-knowledge" onClick={() => setTab(tab === "knowledge" ? null : "knowledge")}>
                <span className="studio-stage-number">04</span><span aria-hidden="true" className="studio-stage-icon">▤</span><span className="flex-1 text-left">Knowledge</span><ChevronDown className={cx("h-5 w-5 transition-transform", tab === "knowledge" && "rotate-180")} />
              </button>
              {tab === "knowledge" ? <div id="stage-knowledge" className="grid gap-3 border-t border-cyan-200/15 p-4">
                    <div className="rounded-xl border border-white/10 bg-black/20 p-3 space-y-3">
                      <div className="text-sm font-semibold">Knowledge Base (MVP)</div>
                      <div className="text-xs text-white/60">
                        Add private notes, FAQs, and reference docs. Thomas will use this when answering.
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <AddSourceSection
                          selectedId={selectedId ?? ""}
                          onAdded={() => selectedId && loadKnowledge(selectedId)}
                        />
                      </div>

                      <AddNoteForm
                        selectedId={selectedId ?? ""}
                        onAdded={() => selectedId && loadKnowledge(selectedId)}
                      />

                      <div className="text-xs text-white/50">
                        PDFs:{" "}
                        <button
                          type="button"
                          onClick={triggerKnowledgeBrowse}
                          disabled={knowledgeUploading || !selectedId}
                          className="text-cyan-400 hover:text-cyan-300 underline disabled:opacity-50"
                        >
                          upload PDF
                        </button>
                        <input
                          ref={knowledgeFileInputRef}
                          type="file"
                          accept=".pdf,application/pdf"
                          className="sr-only"
                          tabIndex={-1}
                          aria-hidden
                          onChange={handleKnowledgeFileChange}
                        />
                        {knowledgeUploading && " …uploading"}
                      </div>

                      {knowledgeItems.length > 0 && (
                        <div>
                          <div className="text-xs text-white/50 mb-2">Items ({knowledgeItems.length})</div>
                          <div className="flex flex-col gap-2 max-h-48 overflow-y-auto">
                            {knowledgeItems.map((k) => (
                              <div
                                key={k.id}
                                className="flex items-center justify-between rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-xs"
                              >
                                <span className="text-white/90 truncate flex-1">
                                  {k.displayName ?? k.id.slice(0, 8)}
                                </span>
                                <span className="text-white/40 shrink-0 mx-2">
                                  {k.type === "note"
                                    ? "Note"
                                    : k.type === "url"
                                      ? "URL"
                                      : k.type === "pdf"
                                        ? "PDF"
                                        : k.type === "faq"
                                          ? "FAQ"
                                          : k.type === "web_crawler"
                                            ? "Web"
                                            : k.type === "tables"
                                              ? "Table"
                                              : k.type}
                                </span>
                                <span className="text-emerald-400 shrink-0" title="Added to knowledge base" aria-label="Added">
                                  <Check className="h-4 w-4" strokeWidth={2.5} />
                                </span>
                                <button
                                  type="button"
                                  onClick={() => removeKnowledgeItem(k.id)}
                                  className="text-red-400 hover:text-red-300 shrink-0 ml-1"
                                  aria-label="Remove"
                                >
                                  ×
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
              </div> : null}
            </section>
            <section className={cx("studio-stage", tab === "capabilities" && "studio-stage-open")}>
              <button type="button" className="studio-stage-trigger" aria-expanded={tab === "capabilities"} aria-controls="stage-capabilities" onClick={() => setTab(tab === "capabilities" ? null : "capabilities")}>
                <span className="studio-stage-number">05</span><span aria-hidden="true" className="studio-stage-icon">✧</span><span className="flex-1 text-left">Capabilities</span><ChevronDown className={cx("h-5 w-5 transition-transform", tab === "capabilities" && "rotate-180")} />
              </button>
              {tab === "capabilities" ? <div id="stage-capabilities" className="grid gap-3 border-t border-cyan-200/15 p-4">
                    <div className="rounded-xl border border-cyan-400/20 bg-cyan-500/5 p-4">
                      <AgentCapabilitiesPanel agentId={selectedId} />
                    </div>
              </div> : null}
            </section>
            <section className={cx("studio-stage", tab === "tools" && "studio-stage-open")}>
              <button type="button" className="studio-stage-trigger" aria-expanded={tab === "tools"} aria-controls="stage-tools" onClick={() => setTab(tab === "tools" ? null : "tools")}>
                <span className="studio-stage-number">06</span><span aria-hidden="true" className="studio-stage-icon">⚙</span><span className="flex-1 text-left">Tools</span><ChevronDown className={cx("h-5 w-5 transition-transform", tab === "tools" && "rotate-180")} />
              </button>
              {tab === "tools" ? <div id="stage-tools" className="grid gap-3 border-t border-cyan-200/15 p-4">
                    <div className="grid gap-3">
                      <div className="text-sm font-semibold">Tools</div>
                      <label className="flex items-center justify-between rounded-xl border border-white/10 bg-black/20 p-3">
                        <div>
                          <div className="text-sm font-semibold">CRM Context</div>
                          <div className="text-xs text-white/60">
                            Read contact/conversation history when available.
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={toolCrm}
                          onChange={(e) => setToolCrm(e.target.checked)}
                        />
                      </label>

                      <label className="flex items-center justify-between rounded-xl border border-white/10 bg-black/20 p-3">
                        <div>
                          <div className="text-sm font-semibold">Tasks</div>
                          <div className="text-xs text-white/60">
                            Create follow-ups and reminders.
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={toolTasks}
                          onChange={(e) => setToolTasks(e.target.checked)}
                        />
                      </label>

                      <label className="flex items-center justify-between rounded-xl border border-white/10 bg-black/20 p-3">
                        <div>
                          <div className="text-sm font-semibold">Automations</div>
                          <div className="text-xs text-white/60">
                            Trigger workflows (when enabled).
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={toolAutomations}
                          onChange={(e) => setToolAutomations(e.target.checked)}
                        />
                      </label>

                      <label className="flex items-center justify-between rounded-xl border border-white/10 bg-black/20 p-3">
                        <div>
                          <div className="text-sm font-semibold">Site Context</div>
                          <div className="text-xs text-white/60">
                            Reads site metadata/branding to answer consistently.
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={toolSiteContext}
                          onChange={(e) => setToolSiteContext(e.target.checked)}
                        />
                      </label>
                    </div>
              </div> : null}
            </section>
            <section className={cx("studio-stage", tab === "deploy" && "studio-stage-open")}>
              <button type="button" className="studio-stage-trigger" aria-expanded={tab === "deploy"} aria-controls="stage-deploy" onClick={() => setTab(tab === "deploy" ? null : "deploy")}>
                <span className="studio-stage-number">07</span><span aria-hidden="true" className="studio-stage-icon">↗</span><span className="flex-1 text-left">Deploy</span><ChevronDown className={cx("h-5 w-5 transition-transform", tab === "deploy" && "rotate-180")} />
              </button>
              {tab === "deploy" ? <div id="stage-deploy" className="grid gap-3 border-t border-cyan-200/15 p-4">
                    <div className="grid gap-3">
                      <div className="text-sm font-semibold">Deploy to a Site</div>

                      <div className="rounded-xl border border-white/10 bg-black/20 p-3">
                        <div className="text-xs text-white/60">Consultant ID (your userId)</div>
                        <input
                          value={consultantId}
                          onChange={(e) => setConsultantId(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none"
                          placeholder="Your user ID to fetch your sites"
                        />
                        <div className="mt-2 text-xs text-white/50">
                          Your user ID fetches sites you own. Use the same ID from your
                          session.
                        </div>
                      </div>

                      <div className="rounded-xl border border-white/10 bg-black/20 p-3">
                        <div className="text-xs text-white/60">Select Site</div>
                        <select
                          value={selectedSiteId}
                          onChange={(e) => setSelectedSiteId(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none"
                        >
                          <option value="">— choose —</option>
                          {sites.map((s) => (
                            <option key={s.id} value={s.id}>
                              {(s.name ?? s.domain ?? s.slug ?? s.id).slice(0, 80)}
                            </option>
                          ))}
                        </select>

                        <div className="mt-3 rounded-xl border border-white/10 bg-black/20 p-3">
                          <div className="text-xs text-white/60">Allowed Domains (optional)</div>
                          <input
                            value={allowedDomains}
                            onChange={(e) => setAllowedDomains(e.target.value)}
                            className="mt-1 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none"
                            placeholder="example.com, www.client.com (comma-separated, empty = any)"
                          />
                          <div className="mt-1 text-xs text-white/50">
                            Restrict where this widget can run. Leave empty to allow all origins.
                          </div>
                        </div>

                        <div className="mt-3 rounded-xl border border-white/10 bg-black/20 p-3">
                          <label className="flex items-center justify-between">
                            <span className="text-xs text-white/60">Require consent banner</span>
                            <input
                              type="checkbox"
                              checked={consentRequired}
                              onChange={(e) => setConsentRequired(e.target.checked)}
                            />
                          </label>
                          {consentRequired ? (
                            <textarea
                              value={consentText}
                              onChange={(e) => setConsentText(e.target.value)}
                              className="mt-2 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none"
                              rows={2}
                              placeholder="This chat may be recorded and stored for follow-up. By continuing you agree."
                            />
                          ) : null}
                          <div className="mt-1 text-xs text-white/50">
                            Visitors must acknowledge before chatting (compliance).
                          </div>
                        </div>

                        <div className="mt-3 rounded-xl border border-white/10 bg-black/20 p-3">
                          <div className="text-xs text-white/60">Webchat retention (days)</div>
                          <select
                            value={retentionDays}
                            onChange={(e) => setRetentionDays(Number(e.target.value))}
                            className="mt-1 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none"
                          >
                            <option value={7}>7 days</option>
                            <option value={30}>30 days</option>
                            <option value={90}>90 days</option>
                            <option value={365}>365 days</option>
                          </select>
                          <div className="mt-1 text-xs text-white/50">
                            Delete webchat messages older than this.
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const r = await fetch("/api/app/retention-cleanup", {
                                  method: "POST",
                                  credentials: "include",
                                });
                                const j = await r.json().catch(() => ({}));
                                if (j?.ok) {
                                  alert(
                                    `Cleanup done: ${j.messagesDeleted ?? 0} messages, ${j.conversationsDeleted ?? 0} convos, ${j.contactsDeleted ?? 0} contacts removed.`
                                  );
                                } else {
                                  alert(j?.error ?? "Cleanup failed.");
                                }
                              } catch {
                                alert("Cleanup request failed.");
                              }
                            }}
                            className="mt-2 rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-3 py-2 text-xs hover:bg-cyan-500/15"
                          >
                            Run retention cleanup now
                          </button>
                        </div>

                        <div className="mt-3 flex gap-2">
                          <button
                            onClick={bindToSite}
                            disabled={!selectedId || !selectedSiteId}
                            className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-black hover:bg-white/90 disabled:opacity-50"
                          >
                            Generate Widget Key
                          </button>
                          <button
                            type="button"
                            onClick={() => void saveAgent({ context: "general" })}
                            disabled={!selectedId}
                            className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-sm hover:bg-white/10 disabled:opacity-50"
                          >
                            Save
                          </button>
                        </div>
                      </div>

                      <div className="rounded-xl border border-white/10 bg-black/20 p-3">
                        <div className="text-sm font-semibold">Embed</div>
                        <div className="mt-1 text-xs text-white/60">
                          Paste this into your site (or inject via your site builder). The
                          widgetKey should be treated like a secret.
                        </div>

                        <pre className="mt-3 overflow-auto rounded-xl border border-white/10 bg-black/40 p-3 text-xs text-white/80">
                          {widgetKey
                            ? `<script>
  window.TROO_AGENT_CONFIG = {
    widgetKey: "${widgetKey}",
    context: { pageType: "site", source: "embed" }
  };
</script>
<script src="${origin || "https://your-domain.com"}/widget/loader.js" async></script>`
                            : "Generate a widgetKey first."}
                        </pre>
                      </div>

                      <div className="mt-4 rounded-xl border border-cyan-400/20 bg-cyan-500/5 p-3">
                        <div className="text-sm font-semibold">Link to World Building</div>
                        <div className="mt-1 text-xs text-white/60">
                          Assign this agent to a building in Troo Town or your World Explorer world.
                          Generate an API key from the building (or World Editor commerce node), then paste it here.
                        </div>
                        {buildingWorldId && buildingBuildingId ? (
                          <div className="mt-3 rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-white/80">
                            Linked to: {buildingWorldId} / {buildingBuildingId}
                          </div>
                        ) : null}
                        <div className="mt-3 flex gap-2">
                          <div className="flex-1">
                            <div className="text-[10px] text-white/50 mb-1">Generate API key (Troo Town)</div>
                            <div className="flex gap-2">
                              <select
                                value={buildingKeyGenBuilding}
                                onChange={(e) => setBuildingKeyGenBuilding(e.target.value)}
                                className="flex-1 rounded-xl border border-white/10 bg-black/30 px-2 py-1.5 text-xs outline-none"
                              >
                                {TROO_TOWN_BUILDINGS.map((b) => (
                                  <option key={b.id} value={b.id}>{b.name}</option>
                                ))}
                              </select>
                              <button
                                onClick={generateBuildingApiKey}
                                disabled={buildingKeyGenLoading}
                                className="rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/30 disabled:opacity-50"
                              >
                                {buildingKeyGenLoading ? "..." : "Generate"}
                              </button>
                            </div>
                          </div>
                        </div>
                        <div className="mt-3">
                          <div className="text-[10px] text-white/50 mb-1">Building API Key</div>
                          <div className="flex gap-2">
                            <input
                              value={buildingKeyInput}
                              onChange={(e) => setBuildingKeyInput(e.target.value)}
                              placeholder="Paste API key from World Editor or Generate above"
                              className="flex-1 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs outline-none"
                            />
                            <button
                              onClick={bindToBuilding}
                              disabled={!buildingKeyInput.trim() || !selectedId || buildingLinkLoading}
                              className="rounded-xl bg-cyan-500/30 border border-cyan-400/40 px-4 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/40 disabled:opacity-50"
                            >
                              {buildingLinkLoading ? "..." : "Link Agent"}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
              </div> : null}
            </section>

          <div className="space-y-3">
            <div className="rounded-2xl border border-cyan-300/20 bg-slate-950/75 backdrop-blur-md"><details className="studio-disclosure"><summary>Test Chat & diagnostics<ChevronDown className="h-4 w-4" /></summary>
              <div className="border-b border-white/10 p-3">
                <div className="text-sm font-semibold">Test Chat</div>
                <div className="mt-1 text-xs text-white/60">
                  Preview behavior before deploying. (Wire to real LLM endpoint next.)
                </div>
                {(agentRuntimeType === "executive_admin" || name.trim().toUpperCase() === "SKIPPER") ? (
                  <div
                    className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-2 text-[11px] leading-snug text-amber-50"
                    role="status"
                  >
                    Test Chat uses lightweight SKIPPER runtime. Full orchestration runs in Executive Administration.
                  </div>
                ) : null}
                {runtimeDiag?.capabilities ? (
                  <div className="mt-3 rounded-lg border border-white/10 bg-black/25 p-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-white/50">
                      Runtime capabilities
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {(
                        [
                          ["executiveOrchestrator", "Executive Orchestrator"],
                          ["analytics", "Analytics"],
                          ["crm", "CRM"],
                          ["bentley", "Bentley"],
                          ["memory", "Memory"],
                          ["voice", "Voice"],
                          ["agentNetwork", "Agent network"],
                        ] as const
                      ).map(([key, label]) => {
                        const st = runtimeDiag.capabilities[key];
                        const cls =
                          st === "connected"
                            ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-100"
                            : st === "partial"
                              ? "border-amber-500/35 bg-amber-500/15 text-amber-100"
                              : "border-rose-500/30 bg-rose-500/10 text-rose-100";
                        return (
                          <span
                            key={key}
                            className={cx("rounded-md border px-2 py-0.5 text-[10px] font-medium", cls)}
                          >
                            {label}: {st}
                          </span>
                        );
                      })}
                    </div>
                    {runtimeDiag.capabilityNotes && runtimeDiag.capabilityNotes.length > 0 ? (
                      <div className="mt-2 text-[10px] text-amber-100/90">{runtimeDiag.capabilityNotes[0]}</div>
                    ) : null}
                    {runtimeDiag.fallbackReason ? (
                      <div className="mt-2 text-[10px] text-rose-200/90">Fallback: {runtimeDiag.fallbackReason}</div>
                    ) : null}
                  </div>
                ) : null}
                {(agentRuntimeType === "executive_admin" || name.trim().toUpperCase() === "SKIPPER") &&
                knowledgeItems.length === 0 ? (
                  <div className="mt-3 rounded-lg border border-amber-400/35 bg-amber-500/10 px-2 py-2 text-[10px] text-amber-50">
                    No knowledge items for this executive agent. The executive system prompt still applies; add PDFs,
                    notes, or FAQs so answers stay grounded in your materials.
                  </div>
                ) : null}
              </div>

              <div className="max-h-[420px] space-y-2 overflow-auto p-3">
                {testLog.map((m, idx) => (
                  <div
                    key={idx}
                    className={cx(
                      "rounded-xl border p-3 text-sm",
                      m.role === "user"
                        ? "border-cyan-400/20 bg-cyan-500/10"
                        : "border-orange-400/20 bg-orange-500/10"
                    )}
                  >
                    <div className="mb-1 text-[10px] uppercase tracking-wide text-white/60">
                      {m.role}
                    </div>
                    <div className="whitespace-pre-wrap">{m.text}</div>
                  </div>
                ))}
              </div>

              <div className="border-t border-white/10 p-3">
                <div className="flex gap-2">
                  <input
                    value={testInput}
                    onChange={(e) => setTestInput(e.target.value)}
                    onKeyDown={(e) => (e.key === "Enter" ? sendTest() : null)}
                    className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none"
                    placeholder="Ask something…"
                  />
                  <button
                    onClick={sendTest}
                    className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-black hover:bg-white/90"
                  >
                    Send
                  </button>
                </div>

                <label className="mt-2 flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={testDebugRetrieval}
                    onChange={(e) => setTestDebugRetrieval(e.target.checked)}
                  />
                  <span className="text-xs text-white/60">Debug retrieval (show selected chunks)</span>
                </label>
                <div className="mt-1 text-xs text-white/50">
                  Selected:{" "}
                  <span className="text-white/80">{selectedAgent?.name ?? "—"}</span>
                </div>
                {testDebugChunks && testDebugChunks.length > 0 ? (
                  <div className="mt-3 rounded-xl border border-cyan-400/20 bg-cyan-500/5 p-2 text-xs">
                    <div className="font-semibold text-cyan-300/80 mb-1">Selected chunks:</div>
                    <div className="space-y-1.5 max-h-32 overflow-auto">
                      {testDebugChunks.map((c, i) => (
                        <div
                          key={c.id}
                          className="rounded border border-white/10 bg-black/20 px-2 py-1"
                        >
                          <span className="text-white/50">
                            #{i + 1} {c.id} (score: {c.score})
                          </span>
                          <div className="mt-0.5 truncate text-white/70">{c.preview}…</div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </details></div>

            <div className="rounded-2xl border border-cyan-300/60 bg-slate-950/75 backdrop-blur-md text-xs text-white/60">
              <details className="studio-disclosure"><summary>Isolation guarantee<ChevronDown className="h-4 w-4" /></summary><div className="p-3">Every agent query filters by <span className="text-white/80">userId</span>{" "}and site bindings verify ownership.</div></details>
            </div>
          </div>
          </div>
        </div>
      </div>

      {collabModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70"
          onClick={() => setCollabModalOpen(false)}
        >
          <div
            className="relative w-full max-w-md rounded-2xl border border-white/10 bg-black/95 p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="text-lg font-semibold flex items-center gap-2">
                <Users className="h-5 w-5" />
                Collaborate
              </h3>
              <button
                onClick={() => setCollabModalOpen(false)}
                className="rounded-lg p-1 text-white/60 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-3 text-xs text-white/60">
              Invite approved users by email. They will see this agent with the same workspace ID.
            </p>

            <div className="mt-4">
              <label className="text-xs text-white/60">Invite by email</label>
              <div className="mt-1 flex gap-2">
                <input
                  type="email"
                  value={collabEmail}
                  onChange={(e) => {
                    setCollabEmail(e.target.value);
                    searchEligibleCollaborators(e.target.value);
                  }}
                  onBlur={() => setTimeout(() => setCollabSuggestions([]), 200)}
                  className="flex-1 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none"
                  placeholder="user@example.com"
                />
                <button
                  onClick={() => inviteCollaborator(collabEmail)}
                  disabled={!collabEmail.trim() || collabInviting}
                  className="rounded-xl bg-cyan-500 px-4 py-2 text-sm font-semibold text-black hover:bg-cyan-400 disabled:opacity-50"
                >
                  {collabInviting ? "Inviting…" : "Invite"}
                </button>
              </div>
              {collabSuggestions.length > 0 ? (
                <div className="mt-2 rounded-xl border border-white/10 bg-black/40 py-1">
                  {collabSuggestions.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => {
                        setCollabEmail(u.email ?? "");
                        setCollabSuggestions([]);
                      }}
                      className="w-full px-3 py-2 text-left text-sm hover:bg-white/10"
                    >
                      {u.email}
                      {u.username ? ` (${u.username})` : ""}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="mt-4 border-t border-white/10 pt-3">
              <div className="text-xs font-semibold text-white/80">Current collaborators</div>
              {collaborators.length === 0 ? (
                <p className="mt-2 text-xs text-white/50">No collaborators yet.</p>
              ) : (
                <ul className="mt-2 space-y-1">
                  {collaborators.map((c) => (
                    <li key={c.userId} className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2 text-sm">
                      <span>{c.email}</span>
                      {c.username ? (
                        <span className="text-xs text-white/50">({c.username})</span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function AgentsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-black text-white flex items-center justify-center">
          <div className="text-white/60">Loading…</div>
        </div>
      }
    >
      <AgentsPageContent />
    </Suspense>
  );
}


function WorldDeploymentPanel({agentId}:{agentId:string}){
 const [items,setItems]=useState<{assetId:string;sign:string;assetName:string;agentId:string|null}[]>([]);
 const [message,setMessage]=useState("");
 const [busy,setBusy]=useState(false);
 async function load(){const r=await fetch("/api/world-assets/property-agent",{cache:"no-store"});const j=await r.json();if(!r.ok)throw Error(j.error||"Unable to load properties");setItems(j.items);}
 async function assign(assetId:string){setBusy(true);setMessage("");try{const r=await fetch("/api/world-assets/property-agent",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({assetId,agentId})});const j=await r.json();if(!r.ok)throw Error(j.error||"Assignment failed");await load();setMessage("Property assignment saved.");}catch(e){setMessage(e instanceof Error?e.message:"Assignment failed");}finally{setBusy(false);}}
 return <details className="agency-glass-panel" onToggle={e=>{if(e.currentTarget.open&&agentId){setBusy(true);load().catch(e=>setMessage(String(e.message))).finally(()=>setBusy(false));}}}><summary>World Deployment & Permissions</summary><div className="space-y-3 text-sm"><p>Which owned properties should this agent operate in?</p>{!agentId?<p>Save your agent first.</p>:<>{items.map(item=><div key={item.assetId} className="flex items-center justify-between gap-2"><span>{item.sign||item.assetName}</span><button type="button" disabled={busy||!!item.agentId} onClick={()=>void assign(item.assetId)}>{item.agentId===agentId?"Assigned":item.agentId?"Another agent assigned":"Assign"}</button></div>)}{!items.length&&!busy&&<p>No saved owned properties. Save a property in World Explorer first.</p>}<p className="text-xs text-cyan-200">Private property assignment only. Public deployment consent is not granted.</p></>}{message&&<p role="status">{message}</p>}</div></details>;
}
function AgentCharacterDraft({agentId,preset,avatarUrl,agentName,agentDescription,agentStatus}: {agentId:string;preset?:TrooStudioCharacter;avatarUrl:string;agentName:string;agentDescription:string;agentStatus:string}) {
  const [rail,setRail]=useState<HTMLElement|null>(null);
  useEffect(()=>{setRail(document.getElementById("agency-left-controls"));},[]);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [defaultClip,setDefaultClip]=useState<number|null>(null);
  const [animationNames,setAnimationNames]=useState<string[]>([]);
  const endpoint=characterEndpoint(agentId);
  const [scope,setScope]=useState("");
  const [unsaved,setUnsaved]=useState(false);
  const [missing,setMissing]=useState(false);
  const operation=useRef(false);
  async function restore(signal?:AbortSignal){
    if(operation.current)return;
    operation.current=true;setBusy(true);setError("");setNotice("");
    try{
      const res=await fetch(endpoint+"/model",{cache:"no-store",signal});
      if(res.status===404){if(!signal?.aborted){setMissing(true);setFile(null);setAnimationNames([]);setDefaultClip(null);setUnsaved(false);setNotice("No saved character yet.");}return;}
      if(!res.ok)throw Error("Saved character could not be restored.");
      const blob=await res.blob(),next=new File([blob],"saved-character.glb",{type:"model/gltf-binary"});
      const info=(await import("@/lib/agents/character-glb")).inspectCharacterGlb(await next.arrayBuffer());
      const meta=await fetch(endpoint,{cache:"no-store",signal});if(!meta.ok)throw Error("Character metadata unavailable.");
      const {result}=await meta.json(),rows=Array.isArray(result?.[0])?result[0]:result?.rows??result;
      const saved=rows?.[0]?.defaultClip;
      if(signal?.aborted)return;
      setAnimationNames(info.animationNames);setDefaultClip(Number.isInteger(saved)&&saved>=0&&saved<info.animationNames.length?saved:null);setFile(next);setMissing(false);setUnsaved(false);setNotice("Saved character restored.");
    }catch(e){if(!signal?.aborted)setError(e instanceof Error?e.message:"Restore failed");}
    finally{operation.current=false;if(!signal?.aborted)setBusy(false);}
  }
  useEffect(()=>{
    if(!agentId)return;
    const controller=new AbortController();
    setBusy(true);
    void (async()=>{
      try{
        const value=await characterScope(agentId,controller.signal);
        if(controller.signal.aborted)return;
        setScope(value);
        if(value)await restore(controller.signal);
        else setNotice("Private character storage is unavailable for this agent.");
      }catch{if(!controller.signal.aborted)setError("Character storage unavailable.");}
      finally{if(!controller.signal.aborted)setBusy(false);}
    })();
    return()=>controller.abort();
  },[agentId,endpoint]);
  async function save(){
    if(!file||!agentId||!scope||operation.current)return;
    operation.current=true;setBusy(true);setError("");setNotice("");
    try{await saveAgencyCharacter(agentId,file,defaultClip,scope);setUnsaved(false);setMissing(false);setNotice("Character and embedded animations saved.");}
    catch(e){setError(e instanceof Error?e.message:"Save failed");}
    finally{operation.current=false;setBusy(false);}
  }
  async function loadPreset(){
    if(!preset||operation.current)return;
    if(file&&!window.confirm("Replace the current preview with the original TROO model? Save character to apply the replacement."))return;
    operation.current=true;setBusy(true);setError("");setNotice("");
    try{
      const {loadTrooStudioCharacter}=await import("@/lib/agents/troo-studio-characters");
      const next=await loadTrooStudioCharacter(preset),info=(await import("@/lib/agents/character-glb")).inspectCharacterGlb(await next.arrayBuffer());
      setFile(next);setAnimationNames(info.animationNames);setDefaultClip(null);setUnsaved(true);setNotice("TROO model ready. Save character to keep it.");
    }catch(e){setError(e instanceof Error?e.message:"TROO model unavailable.");}
    finally{operation.current=false;setBusy(false);}
  }
  async function addAnimation(animation:AnimationClip){
    if(!file||operation.current)throw Error("Character is busy.");
    operation.current=true;setBusy(true);setError("");
    try{
      const {appendCharacterMotions,motionFromClip}=await import("@/lib/agents/character-motion-glb");
      const {inspectCharacterGlb}=await import("@/lib/agents/character-glb");
      const bytes=appendCharacterMotions(await file.arrayBuffer(),[motionFromClip(animation)]);
      const info=inspectCharacterGlb(bytes);
      setFile(new File([bytes],file.name,{type:"model/gltf-binary"}));setAnimationNames(info.animationNames);setUnsaved(true);setNotice("Animation added. Select Save character to keep it in your account.");
    }finally{operation.current=false;setBusy(false);}
  }
  return <section className="character-studio relative overflow-hidden rounded-2xl border border-cyan-300/80 bg-[radial-gradient(ellipse_at_top,#164e63_0%,#071525_45%,#020617_80%)] p-5 space-y-4 shadow-[0_0_35px_#0891b240,inset_0_0_25px_#22d3ee20]">
    <AgentIdentityCard name={agentName} description={agentDescription} status={agentStatus} avatarUrl={avatarUrl} model={file ? <AgentGlbPreview animationImport file={file} onAddAnimation={addAnimation} disabled={busy} heightClassName="h-[clamp(420px,60vh,680px)]" /> : undefined} />
    {unsaved&&<p role="status" className="text-xs text-yellow-300">Unsaved character changes. Use Save character to keep them.</p>}
    {rail && createPortal(<div className="space-y-3 agency-left-content"><WorldDeploymentPanel key={agentId} agentId={agentId}/>
    <details className="agency-glass-panel"><summary>Character import & storage</summary><div className="space-y-3"><label className="block text-sm font-semibold text-cyan-200">01 / Import 3D character</label>
    <input type="file" accept=".glb,model/gltf-binary" aria-label="Select GLB character" disabled={busy} onChange={async e => {
      const input = e.currentTarget;
      const next = input.files?.[0];
      input.value = "";
      if (!next) return;
      if (unsaved && !window.confirm("Discard unsaved character changes?")) return;
      setError("");
      if (!next.name.toLowerCase().endsWith(".glb") || next.size < 12 || next.size > 50 * 1024 * 1024) { setError("Choose a GLB file up to 50 MB."); return; }
      const header = new DataView(await next.slice(0, 12).arrayBuffer());
      if (header.getUint32(0, true) !== 0x46546c67 || header.getUint32(4, true) !== 2 || header.getUint32(8, true) !== next.size) { setError("Invalid GLB 2.0 header."); return; }
      try { const {inspectCharacterGlb}=await import("@/lib/agents/character-glb"); const info=inspectCharacterGlb(await next.arrayBuffer()); setAnimationNames(info.animationNames); setDefaultClip(null); setFile(next); setUnsaved(true); } catch(e) {setError(e instanceof Error?e.message:"Invalid character");}
    }} className="block text-xs text-white/70" />
    {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
    {file && <><button type="button" disabled={busy} onClick={() => {if(!unsaved||window.confirm("Discard unsaved character changes?")){setFile(null);setUnsaved(false);}}} className="text-xs text-cyan-200">Remove preview</button></>}
    {file && animationNames.length>0 && <label className="block text-sm text-cyan-200">02 / Default animation <select disabled={busy} className="ml-2 rounded bg-slate-900 p-2 text-white" value={defaultClip??""} onChange={e=>{setDefaultClip(e.target.value===""?null:Number(e.target.value));setUnsaved(true);}}><option value="">None</option>{animationNames.map((name,index)=><option key={index} value={index}>{name}</option>)}</select></label>}
    {preset&&<button type="button" disabled={busy} onClick={()=>void loadPreset()} className="rounded-lg border border-cyan-400 px-3 py-2 text-xs">{missing?"Load TROO model":"Load original "+preset.name+" model"}</button>}
    {unsaved&&<p role="status" className="text-xs text-yellow-300">Unsaved character changes — save before selecting another agent.</p>}
    <div className="flex gap-2"><button type="button" disabled={busy||!file||!scope} onClick={save} className="rounded-lg bg-cyan-500 px-3 py-2 text-black disabled:opacity-40">Save character</button><button type="button" disabled={busy||!agentId||!scope} onClick={()=>{if(!unsaved||window.confirm("Discard unsaved character changes and restore the saved model?"))void restore();}} className="rounded-lg border border-cyan-400 px-3 py-2 disabled:opacity-40">Restore character</button></div>{notice && <p role="status">{notice}</p>}<p className="text-xs text-white/60">{scope?"Private character storage enabled.": "Local preview only. Private storage is not enabled for this agent."}</p></div></details></div>,rail)}
  </section>;
}
