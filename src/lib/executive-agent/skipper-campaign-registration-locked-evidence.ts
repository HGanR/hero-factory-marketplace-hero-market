import "server-only";

import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";

import {
  normalizeCampaignRecoveryProjection,
  createCampaignRecoveryEvidenceDigest,
  type CampaignRecoveryProjection,
} from "./skipper-campaign-recovery-projection";

import type {
  inspectLockedSkipperRecoveryEvidence,
} from "./skipper-commercial-recovery-evidence";

type RecoveryTransaction = Parameters<
  typeof inspectLockedSkipperRecoveryEvidence
>[0];

import {
  isSkipperCampaignTransmissionAuthority,
  type SkipperCampaignTransmissionAuthority,
} from "./skipper-campaign-transmission-authority";

/**
 * Internal transaction-bound campaign evidence reader.
 *
 * Requires an active caller-owned transaction.
 * The transaction owner must establish administrator
 * authorization and execution quiescence.
 *
 * Reviewed records only. Processing records remain
 * protected from administrative queue correction.
 *
 * All historical evidence is joined explicitly so
 * locking does not rely on EXISTS subquery behavior.
 *
 * No independent connection, mutation, transmission,
 * automatic retry, commit or ownership release.
 */
async function readLockedCampaignDelivery(
  transaction: RecoveryTransaction,
  authority: SkipperCampaignTransmissionAuthority,
  reservationId: string,
  signal?: AbortSignal
): Promise<{
  evidence: Record<string, unknown>;
  historicalIdentityConfirmed: boolean;
} | null> {
  signal?.throwIfAborted();

  if (
    !authority ||
    typeof authority !== "object" ||
    Array.isArray(authority)
  ) return null;

  const prototype = Object.getPrototypeOf(authority);

  if (
    prototype !== Object.prototype &&
    prototype !== null
  ) return null;

  const authorityKeys = [
    "campaignRequestId",
    "authorityGeneration",
    "registrationClaimId",
    "adminUserId",
    "approvalId",
    "memberId",
    "recipientEmail",
  ] as const;

  if (
    Reflect.ownKeys(authority).length !==
      authorityKeys.length
  ) return null;

  const normalized: Record<string, unknown> =
    Object.create(null);

  for (const key of authorityKeys) {
    const descriptor =
      Object.getOwnPropertyDescriptor(authority, key);

    if (
      !descriptor ||
      !descriptor.enumerable ||
      !("value" in descriptor)
    ) return null;

    normalized[key] = descriptor.value;
  }

  authority = Object.freeze(
    normalized
  ) as SkipperCampaignTransmissionAuthority;
  if (
    !isSkipperCampaignTransmissionAuthority(authority) ||
    typeof reservationId !== "string" ||
    !/^skipper-[a-f0-9]{64}$/.test(reservationId)
  ) return null;

  const reviewed = Object.freeze({
    campaignRequestId: authority.campaignRequestId,
    authorityGeneration: authority.authorityGeneration,
    registrationClaimId: authority.registrationClaimId,
    adminUserId: authority.adminUserId,
    approvalId: authority.approvalId,
    memberId: authority.memberId,
    recipientEmail: authority.recipientEmail,
  });

  if (
    !isSkipperCampaignTransmissionAuthority(reviewed)
  ) return null;

  const expectedReservationId =
    "skipper-" + createHash("sha256")
      .update(JSON.stringify([
        reviewed.memberId,
        "initial"
      ]))
      .digest("hex");

  if (
    reservationId !== expectedReservationId
  ) return null;

  signal?.throwIfAborted();

  const [rows] = await transaction.execute(sql`
      SELECT
        q.memberId,
        q.campaignRequestId,
        q.authorityGeneration,
        q.claimId,
        q.reservationId,
        q.status AS queueStatus,
        s.adminUserId AS originalAdministratorId,
        r.recipientEmail,
        s.requestFingerprint,
        g.auditId,
        s.fingerprintVersion,

        DATE_FORMAT(
          q.claimedAt,
          '%Y-%m-%dT%H:%i:%s.%fZ'
        ) AS claimedAt,

        DATE_FORMAT(
          q.completedAt,
          '%Y-%m-%dT%H:%i:%s.%fZ'
        ) AS reviewedAt,

        DATE_FORMAT(
          r.selectedAt,
          '%Y-%m-%dT%H:%i:%s.%fZ'
        ) AS selectedAt,

        DATE_FORMAT(
          b.boundAt,
          '%Y-%m-%dT%H:%i:%s.%fZ'
        ) AS boundAt,

        DATE_FORMAT(
          snap.completedAt,
          '%Y-%m-%dT%H:%i:%s.%fZ'
        ) AS snapshotCompletedAt,

        DATE_FORMAT(
          e.sentAt,
          '%Y-%m-%dT%H:%i:%s.%fZ'
        ) AS sentAt,

        e.status AS notificationStatus,

        JSON_UNQUOTE(JSON_EXTRACT(
          e.metadata, '$.approvalId'
        )) AS approvalId,

        JSON_UNQUOTE(JSON_EXTRACT(
          e.metadata, '$.gmailMessageId'
        )) AS gmailMessageId,

        JSON_UNQUOTE(JSON_EXTRACT(
          e.metadata, '$.gmailThreadId'
        )) AS gmailThreadId,

        JSON_UNQUOTE(JSON_EXTRACT(
          e.metadata, '$.authorizationMode'
        )) AS authorizationMode,

        JSON_UNQUOTE(JSON_EXTRACT(
          e.metadata, '$.purpose'
        )) AS purpose,

        JSON_UNQUOTE(JSON_EXTRACT(
          e.metadata, '$.reconciliationRequired'
        )) AS reconciliationRequired,

        JSON_UNQUOTE(JSON_EXTRACT(
          e.metadata, '$.campaignMetadataVersion'
        )) AS campaignMetadataVersion

      FROM skipper_registration_outreach_queue q

      INNER JOIN skipper_campaign_recipients r
        ON r.memberId = q.memberId
        AND BINARY r.requestId =
          BINARY q.campaignRequestId

      INNER JOIN skipper_campaign_scopes s
        ON s.requestId = r.requestId

      INNER JOIN skipper_campaign_authority_bindings b
        ON b.requestId = s.requestId
        AND BINARY b.authorityGeneration =
          BINARY q.authorityGeneration

      INNER JOIN skipper_governance_requests g
        ON g.requestId = s.requestId

      INNER JOIN skipper_campaign_recipient_snapshots snap
        ON snap.requestId = s.requestId

      INNER JOIN email_notifications e
        ON BINARY e.id = BINARY q.reservationId

      WHERE q.memberId = ${reviewed.memberId}

        AND BINARY q.campaignRequestId =
          ${reviewed.campaignRequestId}

        AND BINARY q.authorityGeneration =
          ${reviewed.authorityGeneration}

        AND BINARY q.claimId =
          ${reviewed.registrationClaimId}

        AND BINARY q.reservationId =
          ${reservationId}

        AND q.status = 'review'

        AND q.claimedAt IS NOT NULL

        AND q.claimedAt <= UTC_TIMESTAMP()

        AND q.completedAt IS NOT NULL

        AND q.completedAt >= q.claimedAt

        AND q.completedAt <= UTC_TIMESTAMP()

        AND BINARY r.requestId =
            ${reviewed.campaignRequestId}

            AND r.memberId = q.memberId

            AND BINARY r.recipientEmail =
              ${reviewed.recipientEmail}

            AND BINARY b.authorityGeneration =
              ${reviewed.authorityGeneration}

            AND s.adminUserId =
              ${reviewed.adminUserId}

            AND (
              (s.fingerprintVersion = 2 AND s.specialistConsultationEnabled IS NULL)
              OR (s.fingerprintVersion = 3
                AND s.specialistConsultationEnabled IS NOT NULL
                AND s.specialistConsultationEnabled IN (0, 1))
            )

            AND s.audience = 'pending_accounts'

            AND g.adminUserId = s.adminUserId

            AND g.workflow = 'registration_outreach'

            AND g.action = 'grant'

            AND g.status = 'committed'

            AND BINARY g.requestFingerprint =
              BINARY s.requestFingerprint

            AND g.auditId IS NOT NULL

            AND r.selectedAt <= snap.completedAt

            AND snap.completedAt <= q.claimedAt

            AND b.boundAt <= q.claimedAt

        AND BINARY e.id =
            BINARY q.reservationId

            AND e.userId = q.memberId

            AND BINARY e.recipientEmail =
              ${reviewed.recipientEmail}

            AND e.emailType = 'SKIPPER_OUTREACH'

            AND e.status = 'SENT'

            AND e.sentAt IS NOT NULL

            AND e.sentAt >= q.claimedAt

            AND e.sentAt <= UTC_TIMESTAMP()

            AND CASE
              WHEN JSON_VALID(e.metadata) = 1 THEN

                BINARY JSON_UNQUOTE(JSON_EXTRACT(
                  e.metadata, '$.authorizationMode'
                )) = 'campaign_registration'

                AND BINARY JSON_UNQUOTE(JSON_EXTRACT(
                  e.metadata, '$.campaignRequestId'
                )) = ${reviewed.campaignRequestId}

                AND BINARY JSON_UNQUOTE(JSON_EXTRACT(
                  e.metadata, '$.authorityGeneration'
                )) = ${reviewed.authorityGeneration}

                AND BINARY JSON_UNQUOTE(JSON_EXTRACT(
                  e.metadata, '$.registrationClaimId'
                )) = ${reviewed.registrationClaimId}

                AND BINARY JSON_UNQUOTE(JSON_EXTRACT(
                  e.metadata, '$.approvalId'
                )) = ${reviewed.approvalId}

                AND JSON_TYPE(JSON_EXTRACT(
                  e.metadata, '$.authorizedBy'
                )) = 'INTEGER'

                AND JSON_UNQUOTE(JSON_EXTRACT(
                  e.metadata, '$.authorizedBy'
                )) = ${String(reviewed.adminUserId)}

                AND JSON_TYPE(JSON_EXTRACT(
                  e.metadata, '$.campaignMetadataVersion'
                )) = 'INTEGER'

                AND JSON_UNQUOTE(JSON_EXTRACT(
                  e.metadata, '$.campaignMetadataVersion'
                )) = '1'

                AND BINARY JSON_UNQUOTE(JSON_EXTRACT(
                  e.metadata, '$.purpose'
                )) = 'initial_outreach'

                AND JSON_TYPE(JSON_EXTRACT(
                  e.metadata, '$.gmailMessageId'
                )) = 'STRING'

                AND JSON_UNQUOTE(JSON_EXTRACT(
                  e.metadata, '$.gmailMessageId'
                )) REGEXP '^[A-Za-z0-9_-]{1,191}$'

                AND JSON_TYPE(JSON_EXTRACT(
                  e.metadata, '$.gmailThreadId'
                )) = 'STRING'

                AND JSON_UNQUOTE(JSON_EXTRACT(
                  e.metadata, '$.gmailThreadId'
                )) REGEXP '^[A-Za-z0-9_-]{1,191}$'

                AND JSON_TYPE(JSON_EXTRACT(
                  e.metadata, '$.reconciliationRequired'
                )) = 'BOOLEAN'

                AND JSON_UNQUOTE(JSON_EXTRACT(
                  e.metadata, '$.reconciliationRequired'
                )) = 'false'

              ELSE FALSE
            END

      LIMIT 2
      FOR UPDATE
    `);

  signal?.throwIfAborted();

  if (
    !Array.isArray(rows) ||
    rows.length !== 1
  ) return null;

  const row = rows[0];

  if (
    !row ||
    typeof row !== "object" ||
    Array.isArray(row)
  ) return null;

  const evidence = row as Record<string, unknown>;

  // Compare the returned historical identities against
  // the immutable authority captured before the SQL read.
  // The strict projection interface requires all three
  // additional persisted identities to be present.
  const historicalIdentityConfirmed =
    (
      evidence.originalAdministratorId ===
        reviewed.adminUserId ||
      evidence.originalAdministratorId ===
        String(reviewed.adminUserId)
    ) &&
    evidence.recipientEmail ===
      reviewed.recipientEmail &&
    evidence.approvalId === reviewed.approvalId;

  const confirmed = (
    (
      evidence.memberId === reviewed.memberId ||
      evidence.memberId === String(reviewed.memberId)
    ) &&
    evidence.campaignRequestId ===
      reviewed.campaignRequestId &&
    evidence.authorityGeneration ===
      reviewed.authorityGeneration &&
    evidence.claimId ===
      reviewed.registrationClaimId &&
    evidence.reservationId === reservationId &&
    evidence.queueStatus === "review"
  );

  if (!confirmed) return null;

  return {
    evidence,
    historicalIdentityConfirmed,
  };
}

/**
 * Compatibility interface for historical delivery checks.
 *
 * This interface does not independently authorize
 * administrative correction or transaction commit.
 */
export async function inspectLockedSkipperCampaignDelivery(
  transaction: RecoveryTransaction,
  authority: SkipperCampaignTransmissionAuthority,
  reservationId: string,
  signal?: AbortSignal
): Promise<boolean> {
  return (
    await readLockedCampaignDelivery(
      transaction,
      authority,
      reservationId,
      signal
    )
  ) !== null;
}

function canonicalPositiveInteger(
  value: unknown
): number {
  if (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0
  ) return value;

  if (
    typeof value === "string" &&
    /^[1-9][0-9]{0,15}$/.test(value)
  ) {
    const parsed = Number(value);

    if (
      Number.isSafeInteger(parsed) &&
      parsed > 0 &&
      String(parsed) === value
    ) return parsed;
  }

  throw new Error(
    "INVALID_CAMPAIGN_RECOVERY_DATABASE_INTEGER"
  );
}

export type LockedCampaignRecoveryEvidence = Readonly<{
  evidenceProjectionVersion: 1;
  policyVersion: 1;
  evidenceDigest: string;
  projection: Readonly<CampaignRecoveryProjection>;
}>;

/**
 * Strict persisted evidence interface.
 *
 * All projection fields originate from the same
 * historical locking query.
 *
 * Requires a caller-owned active transaction,
 * administrative authorization and execution quiescence.
 *
 * No independent connection, mutation, commit,
 * transmission, retry or ownership release.
 */
export async function
inspectLockedSkipperCampaignRecoveryProjection(
  transaction: RecoveryTransaction,
  authority: SkipperCampaignTransmissionAuthority,
  reservationId: string,
  signal?: AbortSignal
): Promise<LockedCampaignRecoveryEvidence | null> {
  signal?.throwIfAborted();

  const locked = await readLockedCampaignDelivery(
    transaction,
    authority,
    reservationId,
    signal
  );

  signal?.throwIfAborted();

  if (!locked) return null;

  if (!locked.historicalIdentityConfirmed) {
    throw new Error(
      "INVALID_CAMPAIGN_RECOVERY_HISTORICAL_IDENTITY"
    );
  }

  const row = locked.evidence;

  if (row.reconciliationRequired !== "false") {
    throw new Error(
      "INVALID_CAMPAIGN_RECOVERY_DATABASE_CLASSIFICATION"
    );
  }

  const projection =
    normalizeCampaignRecoveryProjection({
      campaignRequestId: row.campaignRequestId,
      authorityGeneration: row.authorityGeneration,
      registrationClaimId: row.claimId,
      reservationId: row.reservationId,

      memberId: canonicalPositiveInteger(
        row.memberId
      ),

      originalAdministratorId:
        canonicalPositiveInteger(
          row.originalAdministratorId
        ),

      recipientEmail: row.recipientEmail,
      approvalId: row.approvalId,
      requestFingerprint: row.requestFingerprint,
      auditId: row.auditId,
      claimedAt: row.claimedAt,
      reviewedAt: row.reviewedAt,
      selectedAt: row.selectedAt,
      boundAt: row.boundAt,
      snapshotCompletedAt: row.snapshotCompletedAt,
      sentAt: row.sentAt,
      gmailMessageId: row.gmailMessageId,
      gmailThreadId: row.gmailThreadId,
      queueStatus: row.queueStatus,
      authorizationMode: row.authorizationMode,
      notificationStatus: row.notificationStatus,
      purpose: row.purpose,

      reconciliationRequired: false,

      fingerprintVersion:
        canonicalPositiveInteger(
          row.fingerprintVersion
        ),

      campaignMetadataVersion:
        canonicalPositiveInteger(
          row.campaignMetadataVersion
        ),
    });

  const evidenceDigest =
    createCampaignRecoveryEvidenceDigest(
      projection
    );

  signal?.throwIfAborted();

  return Object.freeze({
    evidenceProjectionVersion: 1 as const,
    policyVersion: 1 as const,
    evidenceDigest,
    projection,
  });
}
