import type {
  AuthorityMutation,
  AuthorityReceipt
} from "./skipper-authority-panel-state";

export type GovernanceDecision = Readonly<AuthorityMutation & {
  requestId: string;
  durationHours?: number;
}>;
export type GovernanceOperation = "register" | "execute" | "reconcile" | "cancel";
export type GovernanceIdentity = Readonly<{
  adminUserId: number;
  requestFingerprint: string;
}>;
export type GovernanceObservation = Readonly<{
  status: "registered" | "pending" | "missing" | "committed" | "rejected";
  identity: GovernanceIdentity;
  receipt?: AuthorityReceipt;
}>;

const uuid = (v: unknown): v is string =>
  typeof v === "string" && v.length === 36 &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);

const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

function positiveInteger(v: unknown): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v > 0;
}

/** Used for recovery from tab storage; no administrator identity is accepted here. */
export function parseGovernanceDecision(value: unknown): GovernanceDecision | null {
  if (!record(value) || !uuid(value.requestId) ||
    typeof value.workflow !== "string" || !["registration_outreach", "incoming_reply"].includes(value.workflow) ||
    typeof value.action !== "string" || !["grant", "suspend", "resume", "revoke"].includes(value.action) ||
    typeof value.rationale !== "string" || value.rationale !== value.rationale.trim() ||
    value.rationale.length < 10 || value.rationale.length > 1000 ||
    /[\x00-\x1f\x7f]/.test(value.rationale) || value.humanConfirmed !== true ||
    (value.expectedAuthorityGeneration !== null && !uuid(value.expectedAuthorityGeneration)) ||
    (value.action !== "grant" && value.expectedAuthorityGeneration === null) ||
    Object.keys(value).some(k => !["requestId", "workflow", "action", "rationale", "humanConfirmed",
      "expectedAuthorityGeneration", "durationHours"].includes(k))) return null;
  if (value.action === "grant" ?
    !positiveInteger(value.durationHours) || value.durationHours > 720 :
    value.durationHours !== undefined) return null;
  return Object.freeze({ ...value }) as GovernanceDecision;
}

async function fingerprint(decision: GovernanceDecision, adminUserId: number) {
  const canonical = JSON.stringify([
    "skipper-governance-request-v1", decision.requestId, adminUserId,
    decision.workflow, decision.action, decision.rationale, true,
    decision.expectedAuthorityGeneration, decision.durationHours ?? null
  ]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function boundIdentity(
  value: Record<string, unknown>, decision: GovernanceDecision, prior?: GovernanceIdentity
): Promise<GovernanceIdentity | null> {
  const adminUserId = value.adminUserId;
  if (value.requestId !== decision.requestId || !positiveInteger(adminUserId) ||
    adminUserId > 2147483647 ||
    typeof value.requestFingerprint !== "string" ||
    !/^[0-9a-f]{64}$/.test(value.requestFingerprint) ||
    value.requestFingerprint !== await fingerprint(decision, adminUserId) ||
    (prior && (prior.adminUserId !== adminUserId ||
      prior.requestFingerprint !== value.requestFingerprint))) return null;
  return Object.freeze({ adminUserId, requestFingerprint: value.requestFingerprint });
}

/** A success response is usable only when its evidence binds to this exact reviewed decision. */
export async function parseGovernanceObservation(
  value: unknown, operation: GovernanceOperation, decision: GovernanceDecision, prior?: GovernanceIdentity
): Promise<GovernanceObservation | null> {
  if (!parseGovernanceDecision(decision) || !record(value) || value.ok !== true ||
    value.operation !== operation || !record(value.evidence)) return null;
  const e = value.evidence;
  if (operation === "register") {
    if (e.registrationCommitted !== true || e.status !== "pending") return null;
    const identity = await boundIdentity(e, decision, prior);
    return identity ? Object.freeze({ status: "registered", identity }) : null;
  }
  const journal = operation === "execute" ? e.journal : e;
  if (!record(journal) || journal.workflow !== decision.workflow || journal.action !== decision.action) return null;
  const identity = await boundIdentity(journal, decision, prior);
  if (!identity) return null;

  if (operation === "execute") {
    if (e.ok !== true || e.governanceCommitted !== true ||
      e.workflow !== decision.workflow || e.action !== decision.action ||
      journal.status !== "committed" || !uuid(e.auditId) || journal.auditId !== e.auditId ||
      !record(e.authorization) ||
      e.authorization.authorityGeneration !== journal.resultingAuthorityGeneration) return null;
  } else {
    if (journal.expectedAuthorityGeneration !== decision.expectedAuthorityGeneration) return null;
    if (journal.status === "pending" || journal.status === "missing") {
      if (operation !== "reconcile" || journal.terminal !== false || journal.auditVerified !== false) return null;
      return Object.freeze({ status: journal.status, identity });
    }
    if (journal.status === "rejected") {
      if (journal.terminal !== true || journal.auditVerified !== false ||
        journal.rejectionCode !== "EXECUTIVE_CANCELLED" || !positiveInteger(journal.resolvedAfter) ||
        (operation === "cancel" && journal.rejectionCommitted !== true)) return null;
      return Object.freeze({ status: "rejected", identity });
    }
    if (operation !== "reconcile" || journal.status !== "committed" ||
      journal.terminal !== true || journal.auditVerified !== true ||
      !positiveInteger(journal.resolvedAfter) || !positiveInteger(journal.auditCreatedAfter)) return null;
  }
  if (!uuid(journal.auditId) || !uuid(journal.resultingAuthorityGeneration) ||
    journal.resultingAuthorityGeneration === decision.expectedAuthorityGeneration) return null;
  return Object.freeze({
    status: "committed",
    identity,
    receipt: Object.freeze({
      auditId: journal.auditId,
      workflow: decision.workflow,
      action: decision.action,
      authorityGeneration: journal.resultingAuthorityGeneration
    })
  });
}

export async function requestGovernanceObservation(
  operation: GovernanceOperation, decision: GovernanceDecision,
  prior?: GovernanceIdentity, cancellationConfirmed = false,
  send: typeof fetch = fetch
): Promise<GovernanceObservation> {
  if (!parseGovernanceDecision(decision) ||
    !["register", "execute", "reconcile", "cancel"].includes(operation) ||
    ((operation === "execute" || operation === "cancel") && !prior) ||
    (operation === "cancel" && cancellationConfirmed !== true)) {
    throw new Error("INVALID_GOVERNANCE_COMMAND");
  }
  // One request only; an interrupted or malformed response is never a reason to replay it.
  const response = await send("/api/admin/executive-agent/skipper/governance-requests", {
    method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify({
      operation, decision,
      ...(operation === "cancel" ? { cancellationConfirmed: true } : {})
    })
  });
  if (!response.ok) throw new Error("GOVERNANCE_OUTCOME_UNCONFIRMED");
  const observed = await parseGovernanceObservation(await response.json(), operation, decision, prior);
  if (!observed) throw new Error("GOVERNANCE_OUTCOME_UNCONFIRMED");
  return observed;
}
