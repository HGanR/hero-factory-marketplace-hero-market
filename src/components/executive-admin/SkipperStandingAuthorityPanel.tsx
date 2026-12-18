"use client";

import { useState } from "react";
import { ShieldCheck, RefreshCw } from "lucide-react";

import {
  workflows,
  actions,
  executionFlagNames,
  availableAuthorityActions,
  buildAuthorityMutation,
  type AuthoritySnapshot,
  type AuthorityEntry,
  type Action,
  type Workflow
} from "@/lib/executive-agent/skipper-authority-panel-state";

type Mutation = NonNullable<
  ReturnType<typeof buildAuthorityMutation>
>;

type Receipt = {
  auditId: string;
  workflow: Workflow;
  action: Action;
  authorityGeneration: string;
};

type Props = {
  snapshot: AuthoritySnapshot | null;
  busy: boolean;
  mutationLocked?: boolean;
  error: string | null;
  receipt: Receipt | null;
  onRefresh: () => void;
  onMutation: (mutation: Mutation) => void;
};

const labels: Record<Workflow, string> = {
  registration_outreach: "Registration Outreach",
  incoming_reply: "Incoming Correspondence"
};

const flagLabels = {
  automaticCorrespondence: "Automatic correspondence",
  autonomousCorrespondence: "Autonomous correspondence",
  emailVerification: "Email verification",
  scheduler: "Commercial scheduler",
  outreachSend: "Outreach delivery"
};

const buttonClass =
  "rounded-md border border-cyan-500/60 " +
  "bg-cyan-950/30 px-3 py-2 text-xs " +
  "text-cyan-100 transition " +
  "hover:border-cyan-200 hover:bg-cyan-800/30 " +
  "hover:shadow-[0_0_12px_#22d3ee55] " +
  "disabled:cursor-not-allowed disabled:opacity-40";

const fieldClass =
  "w-full rounded-md border border-cyan-800 " +
  "bg-slate-950/60 p-2 text-sm text-cyan-50 " +
  "outline-none focus:border-cyan-300";

function formatTimestamp(value: number | null) {
  if (value === null) return "Not recorded";

  const date = new Date(value * 1000);

  return Number.isFinite(date.getTime())
    ? date.toLocaleString()
    : "Unavailable";
}

function WorkflowCard({
  workflow,
  entry,
  disabled,
  onMutation
}: {
  workflow: Workflow;
  entry: AuthorityEntry | undefined;
  disabled: boolean;
  onMutation: Props["onMutation"];
}) {
  const [action, setAction] =
    useState<Action | null>(null);

  const [rationale, setRationale] = useState("");
  const [duration, setDuration] = useState("24");
  const [confirmed, setConfirmed] = useState(false);

  const available = entry
    ? availableAuthorityActions(entry)
    : [];

  const mutation = entry && action
    ? buildAuthorityMutation(
        entry,
        action,
        rationale,
        confirmed,
        duration
      )
    : null;

  function reset() {
    setAction(null);
    setRationale("");
    setDuration("24");
    setConfirmed(false);
  }

  return (
    <section className="min-w-0 space-y-3 rounded-lg border border-cyan-500/50 bg-gradient-to-br from-cyan-950/40 to-violet-950/20 p-3 shadow-[inset_0_0_18px_#22d3ee12]">
      <h3 className="text-sm font-semibold text-cyan-100">
        {labels[workflow]}
      </h3>

      <dl className="space-y-2 text-xs text-slate-300">
        <div>
          <dt className="text-cyan-400">Authority status</dt>
          <dd>{entry?.status.replace(/_/g, " ") ?? "Unavailable"}</dd>
        </div>
        <div>
          <dt className="text-cyan-400">Executive ownership</dt>
          <dd>
            {!entry ? "Unverified" :
              entry.executiveOwnershipConfirmed
                ? "Confirmed"
                : "Not confirmed"}
          </dd>
        </div>
        <div>
          <dt className="text-cyan-400">Authority eligibility</dt>
          <dd>
            {!entry ? "Unverified" :
              entry.authorityEligible ? "Eligible" : "Ineligible"}
          </dd>
        </div>
        {entry?.authorization && (
          <>
            <div>
              <dt className="text-cyan-400">Authorized by</dt>
              <dd>{entry.authorization.authorizedBy}</dd>
            </div>
            <div>
              <dt className="text-cyan-400">Expiration</dt>
              <dd>{formatTimestamp(entry.authorization.expiresAfter)}</dd>
            </div>
            <div>
              <dt className="text-cyan-400">Authority generation</dt>
              <dd className="break-all font-mono">
                {entry.authorization.authorityGeneration}
              </dd>
            </div>
          </>
        )}
      </dl>

      <div className="grid grid-cols-2 gap-2">
        {actions.map(item => (
          <button
            key={item}
            type="button"
            className={buttonClass + " capitalize"}
            disabled={disabled || !available.includes(item)}
            aria-pressed={action === item}
            onClick={() => {
              reset();
              setAction(item);
            }}
          >
            {item}
          </button>
        ))}
      </div>

      {action && (
        <div className="space-y-3 rounded-md border border-cyan-700/70 bg-slate-950/50 p-3">
          <p className="text-xs font-semibold uppercase text-cyan-300">
            Confirm {action}
          </p>

          {action === "grant" && (
            <label className="block space-y-1 text-xs">
              <span>Duration in hours (1–720)</span>
              <input
                className={fieldClass}
                type="text"
                inputMode="numeric"
                maxLength={3}
                disabled={disabled}
                value={duration}
                onChange={e => {
                  setDuration(e.target.value);
                  setConfirmed(false);
                }}
              />
            </label>
          )}

          <label className="block space-y-1 text-xs">
            <span>Executive rationale (10–1000 characters)</span>
            <textarea
              className={fieldClass}
              rows={3}
              maxLength={1000}
              disabled={disabled}
              value={rationale}
              onChange={e => {
                setRationale(e.target.value);
                setConfirmed(false);
              }}
            />
          </label>

          <label className="flex items-start gap-2 text-xs text-slate-200">
            <input
              type="checkbox"
              disabled={disabled}
              checked={confirmed}
              onChange={e => setConfirmed(e.target.checked)}
            />
            I explicitly authorize this governance change.
          </label>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={buttonClass}
              disabled={disabled || !mutation}
              onClick={() => {
                if (disabled || !mutation) return;
                onMutation(mutation);
                reset();
              }}
            >
              Register {action} decision
            </button>

            <button
              type="button"
              className={buttonClass}
              disabled={disabled}
              onClick={reset}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

export function SkipperStandingAuthorityPanel({
  snapshot,
  busy,
  mutationLocked = false,
  error,
  receipt,
  onRefresh,
  onMutation
}: Props) {
  return (
    <details className="mt-3 min-w-0 rounded-lg border border-cyan-400/60 bg-slate-950/60 p-3 text-cyan-100 shadow-[0_0_18px_#22d3ee22]">
      <summary className="cursor-pointer text-sm font-semibold">
        <span className="inline-flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-cyan-300" />
          Executive Standing Authority
        </span>
      </summary>

      <div className="mt-3 space-y-3">
        <p className="text-xs text-slate-300">
          Persisted governance controls. Standing authority
          does not independently enable execution.
        </p>

        <button
          type="button"
          className={buttonClass}
          disabled={busy}
          onClick={onRefresh}
        >
          <span className="inline-flex items-center gap-2">
            <RefreshCw className="h-3 w-3" />
            {busy ? "Processing…" : "Refresh authority"}
          </span>
        </button>

        {error && (
          <p role="alert" className="text-xs text-amber-300">
            {error}
          </p>
        )}

        {!snapshot && (
          <p role="status" className="text-xs text-slate-400">
            Authority unavailable. Mutation controls are disabled.
          </p>
        )}

        <div className="grid grid-cols-1 gap-3">
          {workflows.map(workflow => {
            const entry = snapshot?.authorizations.find(
              item => item.workflow === workflow
            );

            return (
              <WorkflowCard
                key={[
                  workflow,
                  entry?.status ?? "unavailable",
                  entry?.authorization?.authorityGeneration ?? "none",
                  entry?.executiveOwnershipConfirmed ?? false
                ].join(":")}
                workflow={workflow}
                entry={entry}
                disabled={busy || mutationLocked || !snapshot || !!error}
                onMutation={onMutation}
              />
            );
          })}
        </div>

        <details className="rounded-md border border-cyan-800 p-3">
          <summary className="cursor-pointer text-xs font-semibold">
            Execution configuration
          </summary>

          <dl className="mt-3 space-y-2 text-xs">
            {executionFlagNames.map(name => (
              <div key={name} className="flex flex-wrap justify-between gap-2">
                <dt>{flagLabels[name]}</dt>
                <dd className="text-slate-300">
                  {!snapshot ? "Unverified" :
                    snapshot.executionFlags[name]
                      ? "Configured on"
                      : "Configured off"}
                </dd>
              </div>
            ))}
          </dl>

          <p className="mt-3 text-xs text-slate-400">
            Configuration indicators are read-only and do not
            establish worker readiness.
          </p>
        </details>

        {receipt && (
          <section
            role="status"
            className="space-y-2 rounded-md border border-cyan-700 p-3 text-xs"
          >
            <h3 className="font-semibold text-cyan-300">
              Confirmed mutation receipt
            </h3>
            <p>{labels[receipt.workflow]} · {receipt.action}</p>
            <p className="break-all">Audit ID: {receipt.auditId}</p>
            <p className="break-all">
              Generation: {receipt.authorityGeneration}
            </p>
          </section>
        )}
      </div>
    </details>
  );
}
