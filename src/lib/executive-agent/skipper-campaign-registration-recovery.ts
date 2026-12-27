import "server-only";

import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";

import {
  inspectLockedSkipperCampaignDelivery,
} from "./skipper-campaign-registration-locked-evidence";

import {
  isSkipperCampaignTransmissionAuthority,
  type SkipperCampaignTransmissionAuthority,
} from "./skipper-campaign-transmission-authority";

type RecoveryTransaction = Parameters<
  typeof inspectLockedSkipperCampaignDelivery
>[0];

/**
 * Internal campaign registration recovery primitive.
 *
 * Requires a caller-owned active transaction,
 * verified recovery administrator authorization,
 * and execution quiescence.
 *
 * The caller must persist the campaign recovery
 * journal within the same transaction and must
 * roll back if any subsequent operation fails.
 *
 * Never sends email, changes notification evidence,
 * releases ownership, retries or commits.
 */
export async function reconcileConfirmedCampaignRegistrationInTransaction(
  transaction: RecoveryTransaction,
  authority: SkipperCampaignTransmissionAuthority,
  reservationId: string,
  signal?: AbortSignal
) {
  signal?.throwIfAborted();

  if (
    !authority ||
    typeof authority !== "object" ||
    Array.isArray(authority)
  ) throw new Error("Invalid campaign recovery authority.");

  const prototype = Object.getPrototypeOf(authority);

  if (
    prototype !== Object.prototype &&
    prototype !== null
  ) throw new Error("Invalid campaign recovery authority.");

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
  ) throw new Error("Invalid campaign recovery authority.");

  const normalized: Record<string, unknown> =
    Object.create(null);

  for (const key of authorityKeys) {
    const descriptor =
      Object.getOwnPropertyDescriptor(authority, key);

    if (
      !descriptor ||
      !descriptor.enumerable ||
      !("value" in descriptor)
    ) throw new Error("Invalid campaign recovery authority.");

    normalized[key] = descriptor.value;
  }

  authority = Object.freeze(
    normalized
  ) as SkipperCampaignTransmissionAuthority;
  if (
    !isSkipperCampaignTransmissionAuthority(authority) ||
    typeof reservationId !== "string" ||
    !/^skipper-[a-f0-9]{64}$/.test(reservationId)
  ) throw new Error("Invalid campaign recovery authority.");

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
  ) throw new Error("Invalid campaign recovery authority.");

  const expectedReservationId =
    "skipper-" + createHash("sha256")
      .update(JSON.stringify([
        reviewed.memberId,
        "initial"
      ]))
      .digest("hex");

  if (
    reservationId !== expectedReservationId
  ) throw new Error("Invalid campaign recovery authority.");

  signal?.throwIfAborted();

  const confirmed =
    await inspectLockedSkipperCampaignDelivery(
      transaction,
      reviewed,
      reservationId,
      signal
    );

  signal?.throwIfAborted();

  if (!confirmed) {
    return {
      status: "held" as const,
      reason: "CAMPAIGN_DELIVERY_EVIDENCE_NOT_CONFIRMED",
      affectedRows: 0,
      messagesSent: 0,
      automaticRetryAllowed: false as const,
      ownershipReleased: false as const,
    };
  }

  // Reassert every historical evidence predicate
  // in the conditional update.

  const [result] = await transaction.execute(sql`
      UPDATE skipper_registration_outreach_queue q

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

      SET
        q.status = 'sent',
        q.completedAt = UTC_TIMESTAMP()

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

  `);

  signal?.throwIfAborted();

  const affectedRows = (
    result as unknown as {
      affectedRows?: unknown;
    }
  )?.affectedRows;

  if (affectedRows !== 1) {
    throw new Error(
      "Campaign recovery conditional update failed."
    );
  }

  return {
    status: "updated_in_transaction" as const,
    reason: "CONFIRMED_CAMPAIGN_QUEUE_CORRECTED",
    affectedRows: 1,
    commitConfirmed: false as const,
    auditRequired: true as const,
    messagesSent: 0,
    automaticRetryAllowed: false as const,
    ownershipReleased: false as const,
  };
}
