"use client";

import { useRef, useState } from "react";
import { SkipperEmailDeliveryDiagnostic } from "./SkipperEmailDeliveryDiagnostic";

const scenarios = [
  ["novice_trust", "Novice Trust Customer"],
  ["experienced_trust", "Experienced Trustee"],
  ["membership", "Membership Inquiry"],
] as const;
type Scenario = typeof scenarios[number][0];

export function SkipperCommercialMockPanel() {
  const [busy, setBusy] = useState<Scenario | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [completed, setCompleted] = useState<Scenario | null>(null);
  const running = useRef(false);

  async function run(scenario: Scenario) {
    if (running.current) return;
    running.current = true;
    setBusy(scenario);
    setDraft("");
    setError("");
    setCompleted(null);
    try {
      const response = await fetch("/api/admin/executive-agent/commercial-mock", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scenario }),
        cache: "no-store",
        signal: AbortSignal.timeout(35000),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "Mock generation failed.");
      if (result.mode !== "synthetic_draft_only" || result.scenario !== scenario || typeof result.draft !== "string") throw new Error("Unexpected mock response.");
      setDraft(result.draft);
      setCompleted(scenario);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Mock generation failed.");
    } finally {
      running.current = false;
      setBusy(null);
    }
  }

  return (
    <>
    <SkipperEmailDeliveryDiagnostic />
    <details className="mt-3 rounded-lg border border-cyan-500/50 bg-slate-950/70 p-3 text-cyan-100">
      <summary className="cursor-pointer text-sm font-semibold">Commercial Intelligence Testing</summary>
      <p className="mt-2 text-xs text-slate-300">Synthetic customer scenarios only. No email is sent.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {scenarios.map(([id, label]) => (
          <button key={id} type="button" disabled={busy !== null} onClick={() => void run(id)}
            className="rounded border border-cyan-500/70 px-3 py-2 text-xs hover:bg-cyan-900/50 disabled:opacity-50">
            {busy === id ? "Generating…" : label}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="mt-3 text-xs text-amber-300">{error}</p>}
      {draft && <div className="mt-3 rounded border border-cyan-800 p-3">
        <p role="status" className="text-xs font-semibold text-cyan-300">{scenarios.find(([id]) => id === completed)?.[1]} · Draft only</p>
        <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-words font-sans text-sm text-slate-200">{draft}</pre>
      </div>}
    </details>
    </>
  );
}
