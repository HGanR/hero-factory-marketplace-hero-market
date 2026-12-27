import "server-only";

import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";

import {
  withSkipperCommercialDb
} from "./skipper-commercial-db";

import {
  isSkipperCampaignTransmissionAuthority,
  type SkipperCampaignTransmissionAuthority,
} from "./skipper-campaign-transmission-authority";

/**
 * Read-only inspection of confirmed campaign delivery.
 *
 * Historical evidence does not grant transmission authority.
 * Missing or ambiguous evidence cannot authorize recovery.
 * No provider calls, queue mutations or automatic retries.
 *
 * A positive result is advisory and must be revalidated
 * inside an authorized recovery transaction.
 */
export async function inspectConfirmedSkipperCampaignDelivery(
  authority: SkipperCampaignTransmissionAuthority,
  reservationId: string
): Promise<boolean> {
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

  const [rows] = await withSkipperCommercialDb(
    db => db.execute(sql`
      SELECT
        q.memberId,
        q.campaignRequestId,
        q.authorityGeneration,
        q.claimId,
        q.reservationId,
        q.status AS queueStatus

      FROM skipper_registration_outreach_queue q

      WHERE q.memberId = ${reviewed.memberId}

        AND BINARY q.campaignRequestId =
          ${reviewed.campaignRequestId}

        AND BINARY q.authorityGeneration =
          ${reviewed.authorityGeneration}

        AND BINARY q.claimId =
          ${reviewed.registrationClaimId}

        AND BINARY q.reservationId =
          ${reservationId}

        AND q.status IN ('processing', 'review')

        AND q.claimedAt IS NOT NULL

        AND q.claimedAt <= UTC_TIMESTAMP()

        AND (
          (
            q.status = 'processing'
            AND q.completedAt IS NULL
          )
          OR (
            q.status = 'review'
            AND q.completedAt IS NOT NULL
            AND q.completedAt >= q.claimedAt
            AND q.completedAt <= UTC_TIMESTAMP()
          )
        )

        AND EXISTS (
          SELECT 1

          FROM skipper_campaign_recipients r

          INNER JOIN skipper_campaign_scopes s
            ON s.requestId = r.requestId

          INNER JOIN skipper_campaign_authority_bindings b
            ON b.requestId = s.requestId

          INNER JOIN skipper_governance_requests g
            ON g.requestId = s.requestId

          INNER JOIN skipper_campaign_recipient_snapshots snap
            ON snap.requestId = s.requestId

          WHERE BINARY r.requestId =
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
        )

        AND EXISTS (
          SELECT 1

          FROM email_notifications e

          WHERE BINARY e.id =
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
        )
      LIMIT 2
    `)
  );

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
    (
      evidence.queueStatus === "processing" ||
      evidence.queueStatus === "review"
    )
  );
}
