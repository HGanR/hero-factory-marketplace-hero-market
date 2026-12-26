import "server-only";

import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";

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
export async function inspectLockedSkipperCampaignDelivery(
  transaction: RecoveryTransaction,
  authority: SkipperCampaignTransmissionAuthority,
  reservationId: string,
  signal?: AbortSignal
): Promise<boolean> {
  signal?.throwIfAborted();

  if (
    !authority ||
    typeof authority !== "object" ||
    Array.isArray(authority)
  ) return false;

  const prototype = Object.getPrototypeOf(authority);

  if (
    prototype !== Object.prototype &&
    prototype !== null
  ) return false;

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
  ) return false;

  const normalized: Record<string, unknown> =
    Object.create(null);

  for (const key of authorityKeys) {
    const descriptor =
      Object.getOwnPropertyDescriptor(authority, key);

    if (
      !descriptor ||
      !descriptor.enumerable ||
      !("value" in descriptor)
    ) return false;

    normalized[key] = descriptor.value;
  }

  authority = Object.freeze(
    normalized
  ) as SkipperCampaignTransmissionAuthority;
  if (
    !isSkipperCampaignTransmissionAuthority(authority) ||
    typeof reservationId !== "string" ||
    !/^skipper-[a-f0-9]{64}$/.test(reservationId)
  ) return false;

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
  ) return false;

  const expectedReservationId =
    "skipper-" + createHash("sha256")
      .update(JSON.stringify([
        reviewed.memberId,
        "initial"
      ]))
      .digest("hex");

  if (
    reservationId !== expectedReservationId
  ) return false;

  signal?.throwIfAborted();

  const [rows] = await transaction.execute(sql`
      SELECT
        q.memberId,
        q.campaignRequestId,
        q.authorityGeneration,
        q.claimId,
        q.reservationId,
        q.status AS queueStatus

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

            AND s.fingerprintVersion = 2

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
  ) return false;

  const row = rows[0];

  if (
    !row ||
    typeof row !== "object" ||
    Array.isArray(row)
  ) return false;

  const evidence = row as Record<string, unknown>;

  return (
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
}
