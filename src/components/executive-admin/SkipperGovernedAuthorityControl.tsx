"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SkipperStandingAuthorityPanel } from "./SkipperStandingAuthorityPanel";
import {
  parseAuthoritySnapshot,
  type AuthorityMutation,
  type AuthorityReceipt,
  type AuthoritySnapshot
} from "@/lib/executive-agent/skipper-authority-panel-state";
import {
  parseGovernanceDecision,
  requestGovernanceObservation,
  type GovernanceDecision,
  type GovernanceIdentity,
  type GovernanceOperation
} from "@/lib/executive-agent/skipper-governance-dashboard";

const storageKey = "skipper.governance.reviewed-decision.v1";
type Active = {
  decision: GovernanceDecision;
  status: "registered" | "unconfirmed" | "pending";
  identity?: GovernanceIdentity;
};

const buttonClass = "rounded-md border border-cyan-500/60 bg-cyan-950/30 px-3 py-2 text-xs text-cyan-100 hover:border-cyan-200 disabled:cursor-not-allowed disabled:opacity-40";

export function SkipperGovernedAuthorityControl({ refreshKey = 0 }: { refreshKey?: number } = {}) {
  const [snapshot, setSnapshot] = useState<AuthoritySnapshot | null>(null);
  const [receipt, setReceipt] = useState<AuthorityReceipt | null>(null);
  const [active, setActive] = useState<Active | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [cancelConfirmed, setCancelConfirmed] = useState(false);
  const current = useRef<Active | null>(null);
  const running = useRef(false);
  const readyRef = useRef(false);

  function updateActive(next: Active | null) {
    current.current = next;
    setActive(next);
    setCancelConfirmed(false);
  }

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/executive-agent/skipper/standing-authority", {
        credentials: "same-origin", cache: "no-store", redirect: "error",
        signal: AbortSignal.timeout(15000)
      });
      const verified = response.ok ? parseAuthoritySnapshot(await response.json()) : null;
      if (!verified) throw new Error("UNVERIFIED_AUTHORITY");
      setSnapshot(verified);
      setStatusError(null);
    } catch {
      setSnapshot(null);
      setStatusError("Current authority could not be verified. New decisions are disabled.");
    }
  }, []);

  useEffect(() => {
    // Restore the exact reviewed request for reconciliation, never execution replay.
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved !== null) {
        const decision = parseGovernanceDecision(JSON.parse(saved));
        if (!decision) throw new Error("INVALID_SAVED_DECISION");
        updateActive({ decision, status: "unconfirmed" });
        setNotice("Recovered a reviewed decision from this tab. Reconcile it before taking further action.");
      }
      readyRef.current = true;
      setReady(true);
    } catch {
      setNotice("Decision recovery is unavailable. Governance mutations are disabled in this tab.");
    }
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (refreshKey > 0) void refresh();
  }, [refreshKey, refresh]);

  async function operate(operation: GovernanceOperation, next: Active, confirmed = false) {
    if (running.current || !readyRef.current) return;
    if (operation === "register" ? current.current !== null : current.current !== next) return;
    if (operation === "execute" && next.status !== "registered") return;
    if (operation === "cancel" && (!confirmed || next.status === "unconfirmed")) return;

    running.current = true;
    setBusy(true);
    setNotice("");
    if (operation === "register") setReceipt(null);
    try {
      // Recovery data must exist before any write request can leave the browser.
      // Session storage retains the reviewed fields across refreshes of this tab.
      if (operation === "register") {
        sessionStorage.setItem(storageKey, JSON.stringify(next.decision));
      }
      updateActive({ ...next, status: "unconfirmed" });
      const observation = await requestGovernanceObservation(
        operation, next.decision, next.identity, confirmed
      );
      if (observation.status === "committed" || observation.status === "rejected") {
        if (observation.receipt) setReceipt(observation.receipt);
        const success = observation.status === "committed"
          ? "Governance commit confirmed. Current authority will be refreshed separately."
          : "Pending decision cancelled. Existing standing authority was not revoked.";
        try {
          sessionStorage.removeItem(storageKey);
          updateActive(null);
          setNotice(success);
        } catch {
          updateActive({ ...next, identity: observation.identity, status: "unconfirmed" });
          setNotice(success + " Recovery storage could not be cleared; reconcile again before a new decision.");
        }
        await refresh();
      } else {
        updateActive({
          decision: next.decision,
          identity: observation.identity,
          status: observation.status === "registered" ? "registered" :
            observation.status === "pending" ? "pending" : "unconfirmed"
        });
        setNotice(observation.status === "registered"
          ? "Decision registered. Nothing has executed. Review it and explicitly choose Execute or Cancel."
          : observation.status === "pending"
            ? "Journal confirms a pending decision. Execution replay is disabled; you may reconcile or cancel it."
            : "Journal did not locate this decision. This is not proof of rollback; reconcile again before further action.");
      }
    } catch {
      if (current.current) {
        updateActive({ ...next, status: "unconfirmed" });
        setNotice("Outcome unconfirmed. Do not repeat the action. Reconcile this exact request.");
      } else {
        setNotice("The reviewed decision could not be saved for recovery. No registration request was sent.");
      }
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function register(mutation: AuthorityMutation) {
    if (running.current || current.current || !readyRef.current || !snapshot || statusError) return;
    try {
      const decision = parseGovernanceDecision({ ...mutation, requestId: crypto.randomUUID() });
      if (!decision) throw new Error("INVALID_DECISION");
      void operate("register", { decision, status: "unconfirmed" });
    } catch {
      setNotice("A secure reviewed decision could not be created. No request was sent.");
    }
  }

  return (
    <div className="space-y-2">
      <SkipperStandingAuthorityPanel
        snapshot={snapshot}
        busy={busy}
        mutationLocked={!ready || !!active}
        error={statusError}
        receipt={receipt}
        onRefresh={() => { if (!running.current) void refresh(); }}
        onMutation={register}
      />
      {notice && <p role="status" className="rounded-md border border-cyan-800 bg-slate-950/70 p-3 text-xs text-cyan-100">{notice}</p>}
      {active && (
        <section className="min-w-0 space-y-3 rounded-md border border-cyan-600/70 bg-slate-950/70 p-3 text-xs text-cyan-100" aria-label="Reviewed governance decision">
          <h3 className="font-semibold text-cyan-300">Reviewed governance decision</h3>
          <dl className="space-y-1">
            <dt className="text-cyan-400">Request ID</dt><dd className="break-all font-mono">{active.decision.requestId}</dd>
            <dt className="text-cyan-400">Action and workflow</dt><dd>{active.decision.action} · {active.decision.workflow.replace(/_/g, " ")}</dd>
            <dt className="text-cyan-400">Rationale</dt><dd className="break-words">{active.decision.rationale}</dd>
            <dt className="text-cyan-400">Expected generation</dt><dd className="break-all">{active.decision.expectedAuthorityGeneration ?? "None"}</dd>
            {active.decision.durationHours !== undefined && <><dt className="text-cyan-400">Grant duration</dt><dd>{active.decision.durationHours} hours</dd></>}
          </dl>
          <p>Keep this tab open until the outcome is confirmed. Reloading restores the decision for reconciliation; it never replays execution.</p>
          <div className="flex flex-wrap gap-2">
            {active.status === "registered" && (
              <button type="button" className={buttonClass} disabled={busy}
                onClick={() => void operate("execute", active)}>Execute registered decision</button>
            )}
            <button type="button" className={buttonClass} disabled={busy}
              onClick={() => void operate("reconcile", active)}>Reconcile journal (read-only)</button>
          </div>
          {active.status !== "unconfirmed" && (
            <div className="space-y-2 border-t border-cyan-800 pt-2">
              <label className="flex gap-2">
                <input type="checkbox" checked={cancelConfirmed} disabled={busy}
                  onChange={e => setCancelConfirmed(e.target.checked)} />
                Cancel only this pending decision, without revoking existing authority.
              </label>
              <button type="button" className={buttonClass} disabled={busy || !cancelConfirmed}
                onClick={() => void operate("cancel", active, cancelConfirmed)}>Cancel pending decision</button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
