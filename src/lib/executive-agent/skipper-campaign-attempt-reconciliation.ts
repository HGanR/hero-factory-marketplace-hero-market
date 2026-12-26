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

  return Object.freeze({
    runId,
    ownershipVerified: true as const,
    schedulerLockedInTransaction: true as const,
    unresolvedAttemptsPresent: unresolved.length === 1,
    ownershipReleaseAllowed: false as const,
    automaticRetryAllowed: false as const,
    transmissionAuthorized: false as const,
  });
}
