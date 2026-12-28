import "server-only";

import { sql } from "drizzle-orm";

import {
  isSkipperAuthorityGeneration,
} from "./skipper-authority-generation";

import type {
  inspectLockedSkipperCampaignExecutionFence,
} from "./skipper-campaign-execution-fence";

type ReconciliationTransaction = Parameters<
  typeof inspectLockedSkipperCampaignExecutionFence
>[0];

export type CampaignAttemptReconciliationEvidence =
  Readonly<{
    runId: string;
    ownershipVerified: true;
    schedulerLockedInTransaction: true;
    unresolvedAttemptsPresent: boolean;
    ownershipReleaseAllowed: false;
    automaticRetryAllowed: false;
    transmissionAuthorized: false;
  }>;

/**
 * Inspect unresolved campaign transmission attempts.
 *
 * Requires a caller-owned active transaction.
 *
 * The scheduler ownership row is locked before the
 * attempt journal is inspected.
 *
 * All attempts are considered, not only attempts
 * belonging to the current scheduler run.
 *
 * An accepted attempt is resolved only when its
 * persisted delivery and queue completion evidence
 * agrees with its execution-bound journal.
 *
 * No ownership release, mutation, recovery,
 * provider transmission or automatic retry occurs.
 */
export async function
inspectLockedSkipperCampaignAttemptReconciliation(
  transaction: ReconciliationTransaction,
  runId: string,
  signal?: AbortSignal
): Promise<CampaignAttemptReconciliationEvidence> {
  return inspect(transaction,runId,signal);
}

export type CampaignReplyOwnIntent = Readonly<{
  incomingId:string; attemptId:string; claimId:string; executionRunId:string; messageDigest:string;
}>;

/** Dispatch-only exception for the exact locked, unresolved intent of this
 * run. Never use for discovery, recovery, disposition, scheduler release or
 * retry. All registration attempts, unrelated reply attempts and orphan
 * sent rows still block. Full binding is independently checked by dispatch. */
export async function inspectLockedSkipperCampaignReplyDispatchReconciliation(
  transaction: ReconciliationTransaction,
  runId: string,
  ownIntent: CampaignReplyOwnIntent,
  signal: AbortSignal
): Promise<CampaignAttemptReconciliationEvidence> {
  if (!ownIntent || !Object.isFrozen(ownIntent) ||
      !/^[a-f0-9]{64}$/.test(ownIntent.incomingId) ||
      !/^[a-f0-9]{64}$/.test(ownIntent.messageDigest) ||
      !isSkipperAuthorityGeneration(ownIntent.attemptId) ||
      !isSkipperAuthorityGeneration(ownIntent.claimId) ||
      ownIntent.executionRunId !== runId ||
      ownIntent.attemptId === ownIntent.claimId || ownIntent.attemptId === runId) {
    throw new Error("CAMPAIGN_REPLY_DISPATCH_INTENT_INVALID");
  }
  return inspect(transaction,runId,signal,ownIntent);
}

async function inspect(
  transaction: ReconciliationTransaction, runId:string, signal?:AbortSignal,
  ownIntent?:CampaignReplyOwnIntent
): Promise<CampaignAttemptReconciliationEvidence> {
  signal?.throwIfAborted();

  if (!isSkipperAuthorityGeneration(runId)) {
    throw new Error(
      "CAMPAIGN_RECONCILIATION_RUN_INVALID"
    );
  }

  const [owners] = await transaction.execute(sql`
    SELECT
      lockId,
      ownerId,
      acquiredAt

    FROM skipper_commercial_scheduler_lock

    WHERE lockId = 'skipper-commercial'
      AND BINARY ownerId = BINARY ${runId}
      AND acquiredAt IS NOT NULL
      AND acquiredAt <= UTC_TIMESTAMP()

    LIMIT 2
    FOR UPDATE
  `);

  signal?.throwIfAborted();

  if (
    !Array.isArray(owners) ||
    owners.length !== 1
  ) {
    throw new Error(
      "CAMPAIGN_RECONCILIATION_OWNERSHIP_UNAVAILABLE"
    );
  }

  const owner = owners[0] as Record<string, unknown>;

  if (
    !owner ||
    typeof owner !== "object" ||
    Array.isArray(owner) ||
    owner.lockId !== "skipper-commercial" ||
    owner.ownerId !== runId ||
    owner.acquiredAt == null
  ) {
    throw new Error(
      "CAMPAIGN_RECONCILIATION_OWNERSHIP_MISMATCH"
    );
  }

  if (ownIntent) {
    const [rows] = await transaction.execute(sql`
      SELECT j.incomingId, j.attemptId, j.claimId, j.executionRunId, j.messageDigest
      FROM skipper_campaign_reply_attempts j
      INNER JOIN skipper_campaign_reply_queue q
        ON BINARY q.incomingId = BINARY j.incomingId
        AND BINARY q.claimId = BINARY j.claimId
        AND BINARY q.executionRunId = BINARY j.executionRunId
      WHERE BINARY j.incomingId = BINARY ${ownIntent.incomingId}
        AND BINARY j.attemptId = BINARY ${ownIntent.attemptId}
        AND BINARY j.claimId = BINARY ${ownIntent.claimId}
        AND BINARY j.executionRunId = BINARY ${runId}
        AND BINARY j.messageDigest = BINARY ${ownIntent.messageDigest}
        AND j.journalVersion = 1 AND j.status = 'intent_recorded'
        AND j.recordedAt <= UTC_TIMESTAMP(6)
        AND j.providerAcceptedAt IS NULL
        AND j.acceptedProviderMessageId IS NULL AND j.acceptedProviderThreadId IS NULL
        AND q.status = 'processing' AND q.completedAt IS NULL
        AND q.claimedAt IS NOT NULL AND q.claimedAt <= j.recordedAt
      LIMIT 2 FOR UPDATE
    `);
    signal?.throwIfAborted();
    if (!Array.isArray(rows) || rows.length !== 1 ||
        !rows[0] || typeof rows[0] !== "object" || Array.isArray(rows[0]) ||
        !["incomingId","attemptId","claimId","executionRunId","messageDigest"].every(key =>
          Object.getOwnPropertyDescriptor(rows[0],key)?.value === ownIntent[key as keyof CampaignReplyOwnIntent])) {
      throw new Error("CAMPAIGN_REPLY_DISPATCH_INTENT_UNCONFIRMED");
    }
  }

  // Positive delivery evidence is required.
  //
  // NOT EXISTS deliberately treats missing evidence,
  // invalid NULL values and inconsistent linkage as
  // unresolved rather than as a successful resolution.

  const [unresolved] = await transaction.execute(sql`
    SELECT 1 AS blocked

    FROM skipper_campaign_transmission_attempts j

    WHERE NOT EXISTS (
      SELECT 1

      FROM skipper_registration_outreach_queue q

      INNER JOIN email_notifications e
        ON BINARY e.id = BINARY j.reservationId
        AND e.userId = q.memberId

      INNER JOIN skipper_campaign_recipients r
        ON BINARY r.requestId =
           BINARY j.campaignRequestId
        AND r.memberId = q.memberId

      WHERE j.status = 'provider_accepted'

        AND j.journalVersion = 1
        AND j.campaignMetadataVersion = 2

        AND j.memberId > 0
        AND j.authorizedBy > 0
        AND j.authorizedBy <= 2147483647

        AND j.attemptId REGEXP
          '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'

        AND j.messageDigest REGEXP
          '^[a-f0-9]{64}$'

        AND BINARY j.approvalId =
          BINARY CONCAT(
            'standing-',
            j.registrationClaimId
          )

        AND BINARY j.reservationId =
          BINARY CONCAT(
            'skipper-',
            SHA2(
              CONCAT(
                '[',
                j.memberId,
                ',"initial"]'
              ),
              256
            )
          )

        AND j.providerAcceptedAt IS NOT NULL
        AND j.recordedAt <= j.providerAcceptedAt
        AND j.providerAcceptedAt <= UTC_TIMESTAMP(6)

        AND j.providerMessageId IS NOT NULL
        AND j.providerMessageId REGEXP
          '^[A-Za-z0-9_-]{1,191}$'

        AND j.providerThreadId IS NOT NULL
        AND j.providerThreadId REGEXP
          '^[A-Za-z0-9_-]{1,191}$'

        AND q.memberId = j.memberId

        AND BINARY q.campaignRunId =
          BINARY j.campaignRunId

        AND BINARY q.campaignRequestId =
          BINARY j.campaignRequestId

        AND BINARY q.authorityGeneration =
          BINARY j.authorityGeneration

        AND BINARY q.claimId =
          BINARY j.registrationClaimId

        AND BINARY q.reservationId =
          BINARY j.reservationId

        AND q.status = 'sent'

        AND q.claimedAt IS NOT NULL
        AND q.claimedAt <= j.recordedAt

        AND q.completedAt IS NOT NULL
        AND q.completedAt <= UTC_TIMESTAMP()

        AND BINARY e.recipientEmail =
          BINARY r.recipientEmail

        AND e.emailType = 'SKIPPER_OUTREACH'
        AND e.status = 'SENT'

        AND e.sentAt IS NOT NULL
        AND e.sentAt >= q.claimedAt
        AND e.sentAt <= q.completedAt
        AND e.sentAt <= UTC_TIMESTAMP()

        AND TIMESTAMPDIFF(
          SECOND,
          e.sentAt,
          j.providerAcceptedAt
        ) = 0

        AND CASE
          WHEN JSON_VALID(e.metadata) = 1 THEN

            BINARY JSON_UNQUOTE(JSON_EXTRACT(
              e.metadata, '$.authorizationMode'
            )) = 'campaign_registration'

            AND BINARY JSON_UNQUOTE(JSON_EXTRACT(
              e.metadata, '$.campaignRunId'
            )) = BINARY j.campaignRunId

            AND BINARY JSON_UNQUOTE(JSON_EXTRACT(
              e.metadata, '$.campaignRequestId'
            )) = BINARY j.campaignRequestId

            AND BINARY JSON_UNQUOTE(JSON_EXTRACT(
              e.metadata, '$.authorityGeneration'
            )) = BINARY j.authorityGeneration

            AND BINARY JSON_UNQUOTE(JSON_EXTRACT(
              e.metadata, '$.registrationClaimId'
            )) = BINARY j.registrationClaimId

            AND BINARY JSON_UNQUOTE(JSON_EXTRACT(
              e.metadata, '$.approvalId'
            )) = BINARY j.approvalId

            AND BINARY JSON_UNQUOTE(JSON_EXTRACT(
              e.metadata, '$.transmissionAttemptId'
            )) = BINARY j.attemptId

            AND BINARY JSON_UNQUOTE(JSON_EXTRACT(
              e.metadata, '$.messageDigest'
            )) = BINARY j.messageDigest

            AND JSON_TYPE(JSON_EXTRACT(
              e.metadata, '$.authorizedBy'
            )) = 'INTEGER'

            AND JSON_UNQUOTE(JSON_EXTRACT(
              e.metadata, '$.authorizedBy'
            )) = CAST(j.authorizedBy AS CHAR)

            AND JSON_TYPE(JSON_EXTRACT(
              e.metadata, '$.campaignMetadataVersion'
            )) = 'INTEGER'

            AND JSON_UNQUOTE(JSON_EXTRACT(
              e.metadata, '$.campaignMetadataVersion'
            )) = '2'

            AND BINARY JSON_UNQUOTE(JSON_EXTRACT(
              e.metadata, '$.purpose'
            )) = 'initial_outreach'

            AND BINARY JSON_UNQUOTE(JSON_EXTRACT(
              e.metadata, '$.gmailMessageId'
            )) = BINARY j.providerMessageId

            AND BINARY JSON_UNQUOTE(JSON_EXTRACT(
              e.metadata, '$.gmailThreadId'
            )) = BINARY j.providerThreadId

            AND JSON_TYPE(JSON_EXTRACT(
              e.metadata, '$.reconciliationRequired'
            )) = 'BOOLEAN'

            AND JSON_UNQUOTE(JSON_EXTRACT(
              e.metadata, '$.reconciliationRequired'
            )) = 'false'

          ELSE FALSE
        END
    )

    LIMIT 1
    FOR UPDATE
  `);

  signal?.throwIfAborted();

  if (
    !Array.isArray(unresolved) ||
    unresolved.length > 1
  ) {
    throw new Error(
      "CAMPAIGN_RECONCILIATION_INSPECTION_UNAVAILABLE"
    );
  }

  if (unresolved.length === 1) {
    const row =
      unresolved[0] as Record<string, unknown>;

    if (
      !row ||
      typeof row !== "object" ||
      Array.isArray(row) ||
      (
        row.blocked !== 1 &&
        row.blocked !== "1"
      )
    ) {
      throw new Error(
        "CAMPAIGN_RECONCILIATION_EVIDENCE_INVALID"
      );
    }
  }

  // The initial-registration journal must never be used for replies.
  // Check the separate reply journal even when every feature flag is off.
  // A registration hold already denies new work/release, so only proceed
  // to the reply checks when registration evidence is clear.
  let replyBlocked = false;
  if (unresolved.length === 0) {
    const replyQuery = sql`
      SELECT 1 AS blocked
      FROM skipper_campaign_reply_attempts j
      WHERE NOT EXISTS (
        SELECT 1
        FROM skipper_campaign_reply_queue q
        INNER JOIN skipper_campaign_incoming_correspondence i
          ON BINARY i.id = BINARY q.incomingId
        INNER JOIN skipper_campaign_recipients r
          ON BINARY r.requestId = BINARY q.campaignRequestId AND r.memberId = q.memberId
        INNER JOIN skipper_campaign_scopes s
          ON BINARY s.requestId = BINARY r.requestId AND s.adminUserId = q.authorizedBy
        INNER JOIN skipper_governance_requests g
          ON BINARY g.requestId = BINARY s.requestId
        INNER JOIN skipper_campaign_authority_bindings b
          ON BINARY b.requestId = BINARY s.requestId
          AND BINARY b.authorityGeneration = BINARY q.authorityGeneration
        WHERE j.status = 'provider_accepted' AND j.journalVersion = 1
          AND j.authorizedBy > 0 AND j.authorizedBy <= 2147483647 AND j.memberId > 0
          AND j.attemptId REGEXP '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
          AND j.attemptId <> j.claimId AND j.attemptId <> j.executionRunId
          AND j.attemptId <> j.campaignRequestId AND j.attemptId <> j.authorityGeneration
          AND j.authorityFingerprint REGEXP '^[a-f0-9]{64}$'
          AND j.recipientDigest REGEXP '^[a-f0-9]{64}$'
          AND j.incomingCiphertextDigest REGEXP '^[a-f0-9]{64}$'
          AND j.contentDigest REGEXP '^[a-f0-9]{64}$'
          AND j.messageDigest REGEXP '^[a-f0-9]{64}$'
          AND s.audience = 'pending_accounts' AND s.repliesEnabled = 1
          AND (
            (s.fingerprintVersion = 2 AND s.specialistConsultationEnabled IS NULL AND j.specialistDigest IS NULL)
            OR (s.fingerprintVersion = 3 AND s.specialistConsultationEnabled = 0 AND j.specialistDigest IS NULL)
            OR (s.fingerprintVersion = 3 AND s.specialistConsultationEnabled = 1 AND j.specialistDigest REGEXP '^[a-f0-9]{64}$')
          )
          AND g.status = 'committed' AND g.action = 'grant' AND g.workflow = 'registration_outreach'
          AND g.adminUserId = j.authorizedBy AND g.auditId IS NOT NULL AND g.resolvedAt IS NOT NULL
          AND BINARY g.requestFingerprint = BINARY s.requestFingerprint
          AND BINARY s.requestFingerprint = BINARY j.authorityFingerprint
          AND BINARY SHA2(r.recipientEmail,256) = BINARY j.recipientDigest
          AND BINARY SHA2(i.contentEncrypted,256) = BINARY j.incomingCiphertextDigest
          AND BINARY q.incomingId = BINARY j.incomingId
          AND BINARY q.claimId = BINARY j.claimId
          AND BINARY q.executionRunId = BINARY j.executionRunId
          AND BINARY q.campaignRequestId = BINARY j.campaignRequestId
          AND BINARY q.authorityGeneration = BINARY j.authorityGeneration
          AND BINARY q.mailboxKey = BINARY j.mailboxKey
          AND BINARY q.agentId = BINARY j.agentId
          AND BINARY q.providerMessageId = BINARY j.incomingProviderMessageId
          AND BINARY q.providerThreadId = BINARY j.providerThreadId
          AND q.memberId = j.memberId AND q.authorizedBy = j.authorizedBy
          AND BINARY i.campaignRequestId = BINARY j.campaignRequestId
          AND BINARY i.authorityGeneration = BINARY j.authorityGeneration
          AND BINARY i.mailboxKey = BINARY j.mailboxKey
          AND BINARY i.agentId = BINARY j.agentId
          AND BINARY i.providerMessageId = BINARY j.incomingProviderMessageId
          AND BINARY i.originalProviderMessageId = BINARY j.originalProviderMessageId
          AND BINARY i.providerThreadId = BINARY j.providerThreadId
          AND i.memberId = j.memberId AND i.authorizedBy = j.authorizedBy
          AND i.encryptionBindingVersion = 1 AND i.contentVersion = 1
          AND i.senderAddressMatched = 1 AND i.untrustedContent = 1
          AND j.providerAcceptedAt IS NOT NULL
          AND j.recordedAt <= j.providerAcceptedAt
          AND j.providerAcceptedAt <= UTC_TIMESTAMP(6)
          AND j.acceptedProviderMessageId REGEXP '^[A-Za-z0-9_-]{1,191}$'
          AND j.acceptedProviderMessageId <> j.incomingProviderMessageId
          AND j.acceptedProviderMessageId <> j.originalProviderMessageId
          AND NOT EXISTS (
            SELECT 1 FROM skipper_campaign_incoming_correspondence other
            WHERE BINARY other.mailboxKey = BINARY j.mailboxKey
              AND BINARY other.providerMessageId = BINARY j.acceptedProviderMessageId
          )
          AND NOT EXISTS (
            SELECT 1 FROM skipper_campaign_transmission_attempts original
            WHERE BINARY original.providerMessageId = BINARY j.acceptedProviderMessageId
          )
          AND BINARY j.acceptedProviderThreadId = BINARY j.providerThreadId
          AND j.providerThreadId REGEXP '^[A-Za-z0-9_-]{1,191}$'
          AND q.status = 'sent' AND q.claimedAt IS NOT NULL
          AND q.createdAt <= q.claimedAt AND q.claimedAt <= j.recordedAt
          AND q.completedAt IS NOT NULL AND j.providerAcceptedAt <= q.completedAt
          AND q.completedAt <= UTC_TIMESTAMP(6)
          AND q.updatedAt = q.completedAt
      )
    `;
    // Only the already locked exact own intent can be excluded, with its
    // complete identity and unresolved shape repeated in the predicate.
    const otherReplies = ownIntent ? sql`${replyQuery}
      AND NOT (
        BINARY j.incomingId = BINARY ${ownIntent.incomingId}
        AND BINARY j.attemptId = BINARY ${ownIntent.attemptId}
        AND BINARY j.claimId = BINARY ${ownIntent.claimId}
        AND BINARY j.executionRunId = BINARY ${runId}
        AND BINARY j.messageDigest = BINARY ${ownIntent.messageDigest}
        AND j.status = 'intent_recorded' AND j.journalVersion = 1
        AND j.providerAcceptedAt IS NULL
        AND j.acceptedProviderMessageId IS NULL AND j.acceptedProviderThreadId IS NULL
      )
      LIMIT 1 FOR UPDATE
    ` : sql`${replyQuery} LIMIT 1 FOR UPDATE`;
    const [replyAttempts] = await transaction.execute(otherReplies);
    signal?.throwIfAborted();
    function blocked(rows: unknown): boolean {
      if (!Array.isArray(rows) || rows.length > 1) {
        throw new Error("CAMPAIGN_REPLY_ATTEMPT_RECONCILIATION_UNAVAILABLE");
      }
      if (rows.length === 0) return false;
      const row = rows[0];
      const value = row && typeof row === "object" && !Array.isArray(row)
        ? Object.getOwnPropertyDescriptor(row,"blocked")?.value : undefined;
      if (value !== 1 && value !== "1") {
        throw new Error("CAMPAIGN_REPLY_ATTEMPT_RECONCILIATION_INVALID");
      }
      return true;
    }
    replyBlocked = blocked(replyAttempts);
    if (!replyBlocked) {
      // Detect the reverse inconsistency: a sent queue row for which the
      // matching positive journal does not exist. Journal inspection
      // above has already required every existing journal to be valid.
      const [orphaned] = await transaction.execute(sql`
        SELECT 1 AS blocked
        FROM skipper_campaign_reply_queue q
        WHERE q.status = 'sent'
          AND NOT EXISTS (
            SELECT 1 FROM skipper_campaign_reply_attempts j
            WHERE BINARY j.incomingId = BINARY q.incomingId
              AND BINARY j.claimId = BINARY q.claimId
              AND j.status = 'provider_accepted'
          )
        LIMIT 1 FOR UPDATE
      `);
      signal?.throwIfAborted();
      replyBlocked = blocked(orphaned);
    }
  }

  return Object.freeze({
    runId,
    ownershipVerified: true as const,
    schedulerLockedInTransaction: true as const,
    unresolvedAttemptsPresent: unresolved.length === 1 || replyBlocked,
    ownershipReleaseAllowed: false as const,
    automaticRetryAllowed: false as const,
    transmissionAuthorized: false as const,
  });
}
