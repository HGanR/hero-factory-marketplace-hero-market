import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { withSkipperCommercialDb } from "./skipper-commercial-db";
import { campaignRegistrationEnabled } from "./skipper-campaign-registration-claim";
import { captureCampaignDatabaseBinding, campaignDatabaseBindingIsCurrent } from "./skipper-campaign-database-binding";
import { getSkipperGoogleConfig } from "./skipper-google-config";
import { normalizeCorrespondenceAddress } from "./skipper-correspondence-identity";
import { parseSkipperDatabaseInteger } from "./skipper-database-integer";
import { isSkipperAuthorityGeneration } from "./skipper-authority-generation";
import { inspectLockedSkipperInterruptedIncomingFence } from "./skipper-campaign-incoming-execution-fence";
import { inspectLockedSkipperInterruptedIncomingScope } from "./skipper-campaign-incoming-scope";
import { inspectLockedSkipperInterruptedConversationThreads } from "./skipper-campaign-conversation-threads";
import { inspectLockedSkipperCampaignAttemptReconciliation } from "./skipper-campaign-attempt-reconciliation";
import { inspectLockedSkipperCampaignIncomingScanReconciliation } from "./skipper-campaign-incoming-scan-reconciliation";
import { readLockedSkipperCampaignIncomingScanCheckpoint } from "./skipper-campaign-incoming-scan-checkpoint-store";
import { normalizeSkipperCampaignIncomingScanCheckpoint } from "./skipper-campaign-incoming-scan-checkpoint-policy";
import { deriveSkipperCampaignIncomingId } from "./skipper-incoming-message-ownership";
import { screenLockedSkipperCampaignIncomingSuppression, assertLockedSkipperCampaignIncomingSuppressionCoverage } from "./skipper-campaign-incoming-suppression";
import type { CampaignIncomingScanPersistenceEvidence } from "./skipper-campaign-incoming-scan-persistence-evidence";

const MAX_COUNTER = 4294967295;
const FLAGS = [
  "SKIPPER_CAMPAIGN_INCOMING_RECOVERY_ENABLED",
  "SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED",
  "SKIPPER_CORRESPONDENCE_SYNC_ENABLED",
  "SKIPPER_CAMPAIGN_THREAD_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_HEADER_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_CONTENT_GATEWAY_ENABLED",
  "SKIPPER_INCOMING_MESSAGE_OWNERSHIP_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_PERSISTENCE_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_COORDINATION_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_DISCOVERY_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_THREAD_PROCESSING_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_SCAN_CHECKPOINT_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_SUPPRESSION_ENABLED",
] as const;

const restricted = Object.freeze({
  mailboxReadAuthorized: false as const, persistenceAuthorized: false as const,
  replyAuthorized: false as const, notificationAuthorized: false as const,
  transmissionAuthorized: false as const, ownershipReleaseAllowed: false as const,
  automaticRetryAllowed: false as const,
});

type Tx = Parameters<typeof inspectLockedSkipperInterruptedIncomingScope>[0];

function reject(): never {
  throw new Error("CAMPAIGN_INCOMING_RECOVERY_UNCONFIRMED");
}
function rows(result: unknown): Record<string, unknown>[] {
  if (!Array.isArray(result) || !Array.isArray(result[0]) || result[0].length > 2)
    return reject();
  const items = result[0] as unknown[];
  if (!items.every(row => !!row && typeof row === "object" && !Array.isArray(row) &&
      Reflect.ownKeys(row).every(key => typeof key === "string" &&
        Object.prototype.hasOwnProperty.call(Object.getOwnPropertyDescriptor(row, key) ?? {}, "value"))))
    return reject();
  return items as Record<string, unknown>[];
}
function one(result: unknown): Record<string, unknown> {
  const r = rows(result);
  if (r.length !== 1) return reject();
  return r[0];
}
function changed(result: unknown): void {
  if (!Array.isArray(result) || !result[0] ||
      Object.getOwnPropertyDescriptor(result[0], "affectedRows")?.value !== 1) reject();
}
function number(value: unknown): number {
  const parsed = parseSkipperDatabaseInteger(value);
  if (!Number.isSafeInteger(parsed)) return reject();
  return parsed;
}
function exact(left: object, right: object): boolean {
  const keys = Object.keys(right);
  return Object.keys(left).length === keys.length &&
    keys.every(key => Object.is(Object.getOwnPropertyDescriptor(left, key)?.value,
      Object.getOwnPropertyDescriptor(right, key)?.value));
}
function enabled(): boolean {
  return campaignRegistrationEnabled() && FLAGS.every(flag => process.env[flag] === "true");
}

async function verifyNoDeliveryHolds(tx: Tx, runId: string, signal: AbortSignal) {
  const checked = await inspectLockedSkipperCampaignAttemptReconciliation(tx, runId, signal);
  signal.throwIfAborted();
  if (!checked || checked.runId !== runId || checked.ownershipVerified !== true ||
      checked.schedulerLockedInTransaction !== true || checked.unresolvedAttemptsPresent !== false ||
      checked.ownershipReleaseAllowed !== false || checked.transmissionAuthorized !== false ||
      checked.automaticRetryAllowed !== false) reject();
  // Constant SQL only. Never treat an unknown send outcome as safe.
  const queries = [
    sql`SELECT 1 AS blocked FROM skipper_registration_outreach_queue WHERE status IN ('processing','review') LIMIT 1 FOR UPDATE`,
    sql`SELECT 1 AS blocked FROM skipper_incoming_reply_queue WHERE status IN ('processing','review') LIMIT 1 FOR UPDATE`,
    sql`SELECT 1 AS blocked FROM skipper_campaign_reply_queue WHERE status IN ('processing','review') LIMIT 1 FOR UPDATE`,
    sql`SELECT 1 AS blocked FROM email_notifications WHERE emailType='SKIPPER_OUTREACH' AND status='PENDING' LIMIT 1 FOR UPDATE`,
    sql`SELECT 1 AS blocked FROM skipper_commercial_scheduler_runs WHERE BINARY runId<>BINARY ${runId} AND status IN ('running','review') LIMIT 1 FOR UPDATE`,
    sql`SELECT 1 AS blocked FROM skipper_campaign_transmission_attempts WHERE BINARY campaignRunId=BINARY ${runId} LIMIT 1 FOR UPDATE`,
    sql`SELECT 1 AS blocked FROM skipper_campaign_reply_attempts WHERE BINARY executionRunId=BINARY ${runId} LIMIT 1 FOR UPDATE`,
  ];
  for (const query of queries) {
    signal.throwIfAborted();
    if (rows(await tx.execute(query)).length !== 0) reject();
  }
  signal.throwIfAborted();
}

/**
 * Reconcile one finalized incoming-only interruption with exactly one
 * independently verified persisted message. No mailbox/provider/AI call,
 * no initial outreach retry, no reply transmission, no inferred completion.
 * Reopen only the prior safe scan cursor, after authenticating ciphertext
 * and committing mandatory suppression screening with the checkpoint.
 * All mutations (including ownership release) are one transaction.
 */
export async function recoverSkipperInterruptedIncomingScan(signal: AbortSignal): Promise<boolean> {
  signal.throwIfAborted();
  if (!enabled()) return false;
  const db = captureCampaignDatabaseBinding();
  const config = getSkipperGoogleConfig();
  const configFingerprint = JSON.stringify(config);
  const admin = (process.env.ADMIN_USERNAME ?? "").trim();
  const mailbox = normalizeCorrespondenceAddress(config.mailbox);
  const agentId = config.agentId;
  const encryptionKey = process.env.SKIPPER_CORRESPONDENCE_ENCRYPTION_KEY;
  if (!mailbox || !admin || !encryptionKey || !/^[A-Za-z0-9_.:-]{1,191}$/.test(agentId)) return reject();
  const mailboxKey = createHash("sha256").update(mailbox, "utf8").digest("hex");
  const current = () => {
    signal.throwIfAborted();
    if (!enabled() || !campaignDatabaseBindingIsCurrent(db) ||
        JSON.stringify(getSkipperGoogleConfig()) !== configFingerprint ||
        (process.env.ADMIN_USERNAME ?? "").trim() !== admin ||
        process.env.SKIPPER_CORRESPONDENCE_ENCRYPTION_KEY !== encryptionKey) reject();
  };

  // Only fixed phase labels are logged. Never log exceptions, provider
  // identifiers, address, secrets, SQL, encrypted or plaintext content.
  let phase = "lock";
  try {
    return await withSkipperCommercialDb(async database => database.transaction(async tx => {
      current();
      const locks = rows(await tx.execute(sql`
        SELECT ownerId FROM skipper_commercial_scheduler_lock
        WHERE lockId='skipper-commercial' AND ownerId IS NOT NULL
        LIMIT 2 FOR UPDATE
      `));
      current();
      if (locks.length === 0) return false;
      if (locks.length !== 1 || !isSkipperAuthorityGeneration(locks[0].ownerId)) return reject();
      const runId = locks[0].ownerId;
      const fence = await inspectLockedSkipperInterruptedIncomingFence(tx, runId, signal);
      current();
      if (!fence) return false; // Normal in-flight/busy execution is untouched.
      if (fence.runId !== runId || fence.stage !== "incoming_sync" ||
          fence.ownershipVerified !== true || fence.schedulerLockedInTransaction !== true ||
          fence.recoveryAuthorized !== false || fence.commitConfirmed !== false ||
          fence.ownershipReleaseAllowed !== false || fence.transmissionAuthorized !== false) return reject();

      phase = "delivery_holds";
      await verifyNoDeliveryHolds(tx, runId, signal);
      current();
      phase = "scope";
      const scope = await inspectLockedSkipperInterruptedIncomingScope(tx, runId, signal);
      current();
      if (scope.status !== "selected" || !Object.isFrozen(scope) ||
          scope.campaignRunId !== runId || scope.stage !== "incoming_sync" ||
          scope.scopeVerified !== true || scope.schedulerLockedInTransaction !== true ||
          scope.commitConfirmed !== false || scope.incomingReadAuthorized !== false ||
          scope.replyAuthorized !== false || scope.notificationAuthorized !== false ||
          scope.transmissionAuthorized !== false || scope.ownershipReleaseAllowed !== false) return reject();
      const scopeCurrent = () => {
        current();
        const now = Math.floor(Date.now() / 1000);
        if (scope.authorizedAfter > now || scope.expiresAt <= now) reject();
      };
      scopeCurrent();
      phase = "checkpoint";
      const before = await readLockedSkipperCampaignIncomingScanCheckpoint(
        tx, scope.campaignRequestId, scope.authorityGeneration, signal
      );
      scopeCurrent();
      if (!before || before.scanState !== "running" || before.lastRunId !== runId ||
          before.activeRunId !== runId || before.attemptReservationId === null ||
          before.attemptThreadId === null || before.outcomeCode !== null ||
          before.scanCompletedAtUs !== null || before.contentNotConfirmedCount !== 0 ||
          before.mailboxKey !== mailboxKey || before.agentId !== agentId ||
          before.authorizedBy !== scope.authorizedBy || before.checkpointVersion >= Number.MAX_SAFE_INTEGER ||
          before.examinedCount >= MAX_COUNTER || before.persistedCount >= MAX_COUNTER) return reject();

      phase = "conversation";
      const cursor = before.conversationAfterReservationId === null ? null :
        Object.freeze({campaignRequestId: before.campaignRequestId, authorityGeneration: before.authorityGeneration,
          afterReservationId: before.conversationAfterReservationId});
      const page = await inspectLockedSkipperInterruptedConversationThreads(tx, runId, cursor, signal);
      scopeCurrent();
      if (page.status !== "selected" || !Object.isFrozen(page) || !exact(page.scope, scope) ||
          page.mailboxReadAuthorized !== false || page.transmissionAuthorized !== false ||
          page.replyAuthorized !== false || page.notificationAuthorized !== false) return reject();
      const thread = page.threads[0];
      if (!thread || !Object.isFrozen(thread) || thread.reservationId !== before.attemptReservationId ||
          thread.providerThreadId !== before.attemptThreadId || thread.campaignRequestId !== scope.campaignRequestId ||
          thread.authorityGeneration !== scope.authorityGeneration || thread.authorizedBy !== scope.authorizedBy ||
          thread.outreachRunId === runId) return reject();

      phase = "persistence";
      // Do not filter out unexpected rows from the interrupted execution.
      const row = one(await tx.execute(sql`
        SELECT id, mailboxKey, agentId, campaignRequestId, authorityGeneration, incomingRunId,
          outboundReservationId, registrationAttemptId, authorizedBy, memberId,
          providerMessageId, providerThreadId, originalProviderMessageId, receivedAtMs, providerAcceptedAtMs,
          encryptionBindingVersion, contentVersion, senderAddressMatched, cryptographicAuthenticationVerified,
          untrustedContent,
          CAST(TIMESTAMPDIFF(MICROSECOND,'1970-01-01 00:00:00',createdAt) AS CHAR) AS createdAtUs
        FROM skipper_campaign_incoming_correspondence
        WHERE BINARY incomingRunId=BINARY ${runId}
        LIMIT 2 FOR UPDATE
      `));
      scopeCurrent();
      const messageId = row.providerMessageId;
      const received = number(row.receivedAtMs);
      const created = number(row.createdAtUs);
      if (typeof messageId !== "string" || !/^[A-Za-z0-9_-]{1,191}$/.test(messageId) ||
          messageId === thread.providerMessageId || row.id !== deriveSkipperCampaignIncomingId(mailboxKey, messageId) ||
          row.mailboxKey !== mailboxKey || row.agentId !== agentId || row.campaignRequestId !== scope.campaignRequestId ||
          row.authorityGeneration !== scope.authorityGeneration || row.incomingRunId !== runId ||
          row.outboundReservationId !== thread.reservationId || row.registrationAttemptId !== thread.registrationAttemptId ||
          number(row.authorizedBy) !== scope.authorizedBy || number(row.memberId) !== thread.memberId ||
          row.providerThreadId !== thread.providerThreadId || row.originalProviderMessageId !== thread.providerMessageId ||
          number(row.providerAcceptedAtMs) !== thread.providerAcceptedAtMs ||
          received <= thread.providerAcceptedAtMs || received >= scope.expiresAt * 1000 ||
          received > Date.now() || created < before.updatedAtUs || Math.floor(created/1000) < received ||
          created > Date.now()*1000 + 999 ||
          number(row.encryptionBindingVersion) !== 1 || number(row.contentVersion) !== 1 ||
          number(row.senderAddressMatched) !== 1 || number(row.cryptographicAuthenticationVerified) !== 0 ||
          number(row.untrustedContent) !== 1 ||
          (before.afterInternalDateMs !== null && before.afterProviderMessageId !== null &&
            (messageId === before.afterProviderMessageId || received < before.afterInternalDateMs ||
              (received === before.afterInternalDateMs && before.afterProviderMessageId.localeCompare(messageId) >= 0)))) return reject();
      const incomingId = row.id as string;
      const owner = one(await tx.execute(sql`
        SELECT mailboxKey, agentId, providerMessageId, providerThreadId, ownerKind, ownerRecordId,
          campaignRequestId, ownershipVersion,
          CAST(TIMESTAMPDIFF(MICROSECOND,'1970-01-01 00:00:00',acquiredAt) AS CHAR) AS acquiredAtUs
        FROM skipper_incoming_message_ownership
        WHERE BINARY mailboxKey=BINARY ${mailboxKey} AND BINARY providerMessageId=BINARY ${messageId}
        LIMIT 2 FOR UPDATE
      `));
      scopeCurrent();
      if (owner.mailboxKey !== mailboxKey || owner.agentId !== agentId || owner.providerMessageId !== messageId ||
          owner.providerThreadId !== thread.providerThreadId || owner.ownerKind !== "campaign" ||
          owner.ownerRecordId !== incomingId || owner.campaignRequestId !== scope.campaignRequestId ||
          number(owner.ownershipVersion) !== 1 || number(owner.acquiredAtUs) < before.updatedAtUs ||
          number(owner.acquiredAtUs) > created) return reject();
      const timing = one(await tx.execute(sql`
        SELECT 1 AS confirmed
        FROM skipper_commercial_scheduler_runs r
        INNER JOIN skipper_campaign_incoming_correspondence i ON BINARY i.incomingRunId=BINARY r.runId
        WHERE BINARY r.runId=BINARY ${runId} AND BINARY i.id=BINARY ${incomingId}
          AND r.status='review' AND r.stage='incoming_sync' AND r.outcomeCode='EXECUTION_INTERRUPTED'
          AND i.createdAt<=r.completedAt AND i.createdAt>=r.startedAt
        LIMIT 2 FOR UPDATE
      `));
      if (number(timing.confirmed) !== 1) return reject();
      scopeCurrent();

      phase = "suppression_screen";
      const evidence: CampaignIncomingScanPersistenceEvidence = Object.freeze({
        campaignRunId: runId, campaignRequestId: before.campaignRequestId, authorityGeneration: before.authorityGeneration,
        scanId: before.scanId, checkpointVersion: before.checkpointVersion, reservationId: thread.reservationId,
        providerThreadId: thread.providerThreadId, persistedCount: 1 as const,
        persistedRecordId: incomingId, providerMessageId: messageId, receivedAtMs: received,
        evidenceCheckedInTransaction: true as const, persistedEvidenceVerified: true as const, commitConfirmed: false as const,
        ...restricted,
      });
      const screened = await screenLockedSkipperCampaignIncomingSuppression(tx, scope, thread, evidence,
        mailbox, mailboxKey, agentId, signal);
      scopeCurrent();
      if (!screened || !Object.isFrozen(screened) || screened.incomingId !== incomingId ||
          screened.memberId !== thread.memberId || screened.campaignRunId !== runId ||
          screened.screeningRecordedInTransaction !== true || screened.commitConfirmed !== false ||
          typeof screened.suppressionPersisted !== "boolean" ||
          screened.replyAuthorized !== false || screened.transmissionAuthorized !== false ||
          screened.notificationAuthorized !== false || screened.ownershipReleaseAllowed !== false ||
          screened.automaticRetryAllowed !== false) return reject();
      phase = "suppression_coverage";
      const coverage = await assertLockedSkipperCampaignIncomingSuppressionCoverage(tx, runId, scope, signal);
      scopeCurrent();
      if (!coverage || coverage.campaignRequestId !== scope.campaignRequestId ||
          coverage.campaignRunId !== runId || coverage.suppressionCoverageVerified !== true ||
          coverage.commitConfirmed !== false || coverage.transmissionAuthorized !== false) return reject();

      phase = "checkpoint_reconcile";
      // Re-examine the same eligible thread on the next scan. Existing
      // evidence excludes its saved message. We cannot claim that the
      // interrupted discovery page was exhausted. If the recipient opted
      // out, only then advance past that now-ineligible conversation.
      const suppressed = screened.suppressionPersisted;
      if (suppressed && before.completedThreadCount >= MAX_COUNTER) return reject();
      const expected = normalizeSkipperCampaignIncomingScanCheckpoint(Object.freeze({
        ...before, scanState: "ready", checkpointVersion: before.checkpointVersion + 1,
        activeRunId: null, attemptReservationId: null, attemptThreadId: null,
        examinedCount: before.examinedCount + 1, persistedCount: before.persistedCount + 1,
        completedThreadCount: before.completedThreadCount + (suppressed ? 1 : 0),
        conversationAfterReservationId: suppressed ? thread.reservationId : before.conversationAfterReservationId,
        continuationReservationId: suppressed ? null : before.continuationReservationId,
        continuationThreadId: suppressed ? null : before.continuationThreadId,
        afterProviderMessageId: suppressed ? null : before.afterProviderMessageId,
        afterInternalDateMs: suppressed ? null : before.afterInternalDateMs,
        outcomeCode: "SCAN_INTERRUPTED_PERSISTENCE_RECONCILED",
      }));
      if (!expected) return reject();
      changed(await tx.execute(sql`
        UPDATE skipper_campaign_incoming_scan_checkpoints
        SET scanState='ready', checkpointVersion=${expected.checkpointVersion}, activeRunId=NULL,
          attemptReservationId=NULL, attemptThreadId=NULL,
          examinedCount=${expected.examinedCount}, persistedCount=${expected.persistedCount},
          completedThreadCount=${expected.completedThreadCount},
          conversationAfterReservationId=${expected.conversationAfterReservationId},
          continuationReservationId=${expected.continuationReservationId}, continuationThreadId=${expected.continuationThreadId},
          afterProviderMessageId=${expected.afterProviderMessageId}, afterInternalDateMs=${expected.afterInternalDateMs},
          outcomeCode=${expected.outcomeCode}, updatedAt=UTC_TIMESTAMP(6)
        WHERE BINARY campaignRequestId=BINARY ${before.campaignRequestId}
          AND BINARY authorityGeneration=BINARY ${before.authorityGeneration} AND BINARY scanId=BINARY ${before.scanId}
          AND checkpointVersion=${before.checkpointVersion} AND BINARY activeRunId=BINARY ${runId}
          AND BINARY lastRunId=BINARY ${runId} AND scanState='running'
          AND BINARY attemptReservationId=BINARY ${thread.reservationId}
          AND BINARY attemptThreadId=BINARY ${thread.providerThreadId}
          AND contentNotConfirmedCount=0 AND outcomeCode IS NULL AND scanCompletedAt IS NULL
      `));
      scopeCurrent();
      const confirmed = await readLockedSkipperCampaignIncomingScanCheckpoint(tx, scope.campaignRequestId, scope.authorityGeneration, signal);
      scopeCurrent();
      if (!confirmed || confirmed.updatedAtUs < before.updatedAtUs ||
          !exact(confirmed, Object.freeze({...expected, updatedAtUs: confirmed.updatedAtUs}))) return reject();

      phase = "release_reconciliation";
      await verifyNoDeliveryHolds(tx, runId, signal);
      scopeCurrent();
      const scanHold = await inspectLockedSkipperCampaignIncomingScanReconciliation(tx, runId, signal);
      scopeCurrent();
      if (!scanHold || scanHold.runId !== runId || scanHold.ownershipVerified !== true ||
          scanHold.schedulerLockedInTransaction !== true || scanHold.unresolvedScansPresent !== false ||
          scanHold.currentRunReadyPresent !== true || scanHold.reconciliationEvidenceOnly !== true ||
          scanHold.commitConfirmed !== false || scanHold.ownershipReleaseAllowed !== false ||
          scanHold.automaticRetryAllowed !== false || scanHold.transmissionAuthorized !== false) return reject();

      phase = "audit";
      // Preserve the original interrupted outcome in an immutable audit
      // event; never log message text or ciphertext.
      const auditId = randomUUID();
      const input = JSON.stringify({version:1, runId, scanId:before.scanId,
        previousStatus:"review", previousOutcome:"EXECUTION_INTERRUPTED",
        previousCheckpointVersion:before.checkpointVersion, incomingId});
      const output = JSON.stringify({version:1, result:"incoming_scan_reconciled",
        checkpointVersion:expected.checkpointVersion, suppressionPersisted:suppressed,
        scanCompleted:false, transmissionAuthorized:false, retryAuthorized:false});
      changed(await tx.execute(sql`
        INSERT INTO executive_agent_audit_logs
          (id,adminUserId,prompt,toolName,actionType,targetType,targetId,inputJson,outputJson,approvalStatus,createdAt)
        VALUES (${auditId},${scope.authorizedBy},NULL,'skipper_campaign_incoming_recovery',
          'incoming_scan_reconciled','campaign_incoming_scan_checkpoint',${before.scanId},
          ${input},${output},'not_required',UTC_TIMESTAMP())
      `));
      const audit = one(await tx.execute(sql`
        SELECT id,adminUserId,toolName,actionType,targetType,targetId,inputJson,outputJson,approvalStatus
        FROM executive_agent_audit_logs WHERE BINARY id=BINARY ${auditId} LIMIT 2 FOR UPDATE
      `));
      scopeCurrent();
      if (audit.id !== auditId || number(audit.adminUserId) !== scope.authorizedBy ||
          audit.toolName !== "skipper_campaign_incoming_recovery" || audit.actionType !== "incoming_scan_reconciled" ||
          audit.targetType !== "campaign_incoming_scan_checkpoint" || audit.targetId !== before.scanId ||
          audit.inputJson !== input || audit.outputJson !== output || audit.approvalStatus !== "not_required") return reject();

      phase = "release";
      // The old run remains in review until this exact conditional update.
      // No other run is manufactured or resumed as running.
      changed(await tx.execute(sql`
        UPDATE skipper_commercial_scheduler_runs
        SET status='deferred', outcomeCode='INCOMING_SCAN_RECOVERED', synchronizedCount=1
        WHERE BINARY runId=BINARY ${runId} AND status='review' AND stage='incoming_sync'
          AND outcomeCode='EXECUTION_INTERRUPTED' AND completedAt IS NOT NULL
          AND synchronizedCount=0 AND registrationSentCount=0 AND replySentCount=0 AND reviewCount=0
      `));
      const recovered = one(await tx.execute(sql`
        SELECT runId,status,stage,outcomeCode,synchronizedCount,registrationSentCount,replySentCount,reviewCount
        FROM skipper_commercial_scheduler_runs WHERE BINARY runId=BINARY ${runId} LIMIT 2 FOR UPDATE
      `));
      scopeCurrent();
      if (recovered.runId !== runId || recovered.status !== "deferred" || recovered.stage !== "incoming_sync" ||
          recovered.outcomeCode !== "INCOMING_SCAN_RECOVERED" || number(recovered.synchronizedCount) !== 1 ||
          number(recovered.registrationSentCount) !== 0 || number(recovered.replySentCount) !== 0 ||
          number(recovered.reviewCount) !== 0) return reject();
      changed(await tx.execute(sql`
        UPDATE skipper_commercial_scheduler_lock SET ownerId=NULL, acquiredAt=NULL
        WHERE lockId='skipper-commercial' AND BINARY ownerId=BINARY ${runId}
      `));
      const released = one(await tx.execute(sql`
        SELECT ownerId,acquiredAt FROM skipper_commercial_scheduler_lock
        WHERE lockId='skipper-commercial' LIMIT 2 FOR UPDATE
      `));
      scopeCurrent();
      if (released.ownerId !== null || released.acquiredAt !== null) return reject();
      return true;
    }), signal);
  } catch {
    // A failed transaction retains review; if commit acknowledgement is
    // lost, the next scheduler acquisition independently checks durable state.
    console.warn("SKIPPER_INCOMING_RECOVERY_UNCONFIRMED", phase);
    return reject();
  }
}
