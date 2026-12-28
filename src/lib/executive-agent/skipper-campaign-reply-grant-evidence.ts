import "server-only";
import { sql } from "drizzle-orm";
import type { SkipperCampaignIncomingScope } from "./skipper-campaign-incoming-scope";
import type { inspectLockedSkipperCampaignReplyRecipient } from "./skipper-campaign-reply-recipient";
import { isSkipperAuthorityGeneration } from "./skipper-authority-generation";
import { verifyHistoricalGovernanceAudit } from "./skipper-governance-historical-audit";
import { type GovernanceFingerprintInput } from "./skipper-governance-fingerprint";

type Tx = Parameters<typeof inspectLockedSkipperCampaignReplyRecipient>[0];
type Scope = Extract<SkipperCampaignIncomingScope, {status:"selected"}>;
function reject(): never { throw new Error("CAMPAIGN_REPLY_GRANT_UNCONFIRMED"); }
function one(rows: unknown): Record<string, unknown> {
  if (!Array.isArray(rows) || rows.length !== 1 || !rows[0] ||
      typeof rows[0] !== "object" || Array.isArray(rows[0])) return reject();
  return rows[0];
}
function json(value: unknown): Record<string, unknown> {
  if (typeof value !== "string" || Buffer.byteLength(value,"utf8") > 16384) return reject();
  try { return one([JSON.parse(value)]); } catch { return reject(); }
}

/** Reconcile the initial grant with the already locked current scope.
 * Historical approval alone cannot establish current authority. Called
 * inside the recipient/claim transaction; never returns raw audit data.
 * V2 absence, V3 false and V3 true must all match their original grant.
 */
export async function inspectLockedSkipperCampaignReplyGrant(
  tx: Tx, scope: Scope, signal: AbortSignal
) {
  return inspectGrant(tx,scope,signal,"reply");
}

/** The notification permission is independent of permission to reply.
 * Use the exact original grant fingerprint, not a notification-only rewrite. */
export async function inspectLockedSkipperCampaignNotificationGrant(
  tx: Tx, scope: Scope, signal: AbortSignal
) {
  return inspectGrant(tx,scope,signal,"notification");
}

async function inspectGrant(tx:Tx,scope:Scope,signal:AbortSignal,mode:"reply"|"notification") {
  signal.throwIfAborted();
  if (!Object.isFrozen(scope) || scope.status !== "selected" ||
      (mode === "reply" ? scope.stage !== "incoming_replies" : scope.stage !== "incoming_sync") || scope.scopeVerified !== true ||
      scope.schedulerLockedInTransaction !== true || scope.commitConfirmed !== false ||
      typeof scope.repliesEnabled !== "boolean" ||
      (mode === "reply" ? scope.repliesEnabled !== true : scope.notificationsEnabled !== true) ||
      scope.specialistConsultationAuthorized !== false ||
      typeof scope.specialistConsultationEnabled !== "boolean" ||
      typeof scope.notificationsEnabled !== "boolean" ||
      (scope.fingerprintVersion !== 2 && scope.fingerprintVersion !== 3) ||
      (scope.fingerprintVersion === 2 && scope.specialistConsultationEnabled) ||
      scope.expiresAt <= Math.floor(Date.now()/1000)) return reject();
  const [journalRows] = await tx.execute(sql`
    SELECT requestId, adminUserId, workflow, action, requestFingerprint,
      expectedAuthorityGeneration, status, auditId, resultingAuthorityGeneration,
      rejectionCode, UNIX_TIMESTAMP(createdAt) AS createdAfter,
      UNIX_TIMESTAMP(resolvedAt) AS resolvedAfter,
      UNIX_TIMESTAMP(UTC_TIMESTAMP()) AS databaseNow
    FROM skipper_governance_requests
    WHERE BINARY requestId = BINARY ${scope.campaignRequestId}
      AND adminUserId = ${scope.authorizedBy}
    LIMIT 2 FOR UPDATE
  `);
  signal.throwIfAborted();
  const journal = one(journalRows);
  if (journal.status !== "committed" || !isSkipperAuthorityGeneration(journal.auditId) ||
      journal.resultingAuthorityGeneration !== scope.initialAuthorityGeneration) return reject();
  const [auditRows] = await tx.execute(sql`
    SELECT id, adminUserId, prompt, toolName, actionType, targetType, targetId,
      CASE WHEN OCTET_LENGTH(inputJson) <= 16384 THEN inputJson ELSE NULL END AS inputJson,
      CASE WHEN OCTET_LENGTH(outputJson) <= 16384 THEN outputJson ELSE NULL END AS outputJson,
      approvalStatus, UNIX_TIMESTAMP(createdAt) AS createdAfter
    FROM executive_agent_audit_logs
    WHERE BINARY id = BINARY ${journal.auditId}
      AND adminUserId = ${scope.authorizedBy}
    LIMIT 2 FOR UPDATE
  `);
  signal.throwIfAborted();
  const audit = one(auditRows);
  const decision = json(audit.inputJson);
  const previous = journal.expectedAuthorityGeneration;
  if ((previous !== null && !isSkipperAuthorityGeneration(previous)) ||
      typeof decision.rationale !== "string") return reject();
  const reviewed: GovernanceFingerprintInput = {
    requestId:scope.campaignRequestId,adminUserId:scope.authorizedBy,
    workflow:"registration_outreach",action:"grant",humanConfirmed:true,
    rationale:decision.rationale,expectedAuthorityGeneration:previous,
    durationHours:scope.durationHours,
    campaignScope:{audience:"pending_accounts",durationHours:scope.durationHours,
      replies:scope.repliesEnabled,notify:scope.notificationsEnabled,
      ...(scope.fingerprintVersion === 3 ? {specialistConsultation:scope.specialistConsultationEnabled} : {})},
  };
  const evidence = verifyHistoricalGovernanceAudit(reviewed,journalRows,auditRows,signal);
  const current = one([json(audit.outputJson).current]);
  if (evidence.auditVerified !== true || evidence.resultingAuthorityGeneration !== scope.initialAuthorityGeneration ||
      current.authorizedAfter !== scope.authorizedAfter || current.expiresAfter !== scope.expiresAt ||
      scope.expiresAt <= Math.floor(Date.now()/1000)) return reject();
  signal.throwIfAborted();
  return Object.freeze({requestFingerprint:evidence.requestFingerprint,
    specialistConsultationRequired:scope.specialistConsultationEnabled,
    grantVerified:true as const,transmissionAuthorized:false as const});
}
