import "server-only";

import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";

import {
  withSkipperCommercialDb,
} from "./skipper-commercial-db";

import {
  campaignRegistrationEnabled,
} from "./skipper-campaign-registration-claim";

import {
  normalizeSkipperCampaignActiveTransmissionAuthority,
} from "./skipper-campaign-active-transmission-authority";

import {
  inspectLockedSkipperCampaignReservationEligibility,
} from "./skipper-campaign-reservation-eligibility";

import {
  SKIPPER_REGISTRATION_TEMPLATE,
} from "./skipper-registration-outreach-template";

export type CampaignRegistrationReservation =
  Readonly<{
    reservationId: string;
    campaignRunId: string;
    campaignRequestId: string;
    authorityGeneration: string;
    registrationClaimId: string;
    memberId: number;
    campaignMetadataVersion: 2;
    commitConfirmed: true;
    transmissionAuthorized: false;
  }>;

function requireAffectedRow(
  result: unknown,
  errorCode: string
): void {
  if (
    (result as { affectedRows?: unknown } | null)
      ?.affectedRows !== 1
  ) {
    throw new Error(errorCode);
  }
}

/**
 * Create and link one campaign registration reservation.
 *
 * The scheduler fence, campaign eligibility inspection,
 * insert and exact claim linkage share one transaction.
 *
 * Any unconfirmed mutation rejects the transaction.
 *
 * No provider calls, transmission, automatic retry,
 * historical recovery or ownership release.
 *
 * A successful receipt is returned only after the
 * database transaction reports successful completion.
 */
export async function reserveSkipperCampaignRegistration(
  input: unknown,
  signal?: AbortSignal
): Promise<CampaignRegistrationReservation | null> {
  signal?.throwIfAborted();

  if (!campaignRegistrationEnabled()) {
    return null;
  }

  const reviewed =
    normalizeSkipperCampaignActiveTransmissionAuthority(
      input
    );

  if (!reviewed) return null;

  const {
    campaignRunId,
    campaignRequestId,
    authorityGeneration,
    registrationClaimId,
    adminUserId,
    approvalId,
    memberId,
    recipientEmail,
  } = reviewed;

  const {
    subject,
    bodyText,
    purpose,
  } = SKIPPER_REGISTRATION_TEMPLATE;

  if (
    purpose !== "initial_outreach" ||
    typeof subject !== "string" ||
    !subject.trim() ||
    typeof bodyText !== "string" ||
    !bodyText.trim()
  ) {
    throw new Error(
      "CAMPAIGN_REGISTRATION_TEMPLATE_INVALID"
    );
  }

  // Preserve the existing initial-outreach identity.
  // Different execution runs must not produce new
  // reservations for the same initial outreach.
  const reservationId =
    "skipper-" + createHash("sha256")
      .update(JSON.stringify([
        memberId,
        "initial"
      ]))
      .digest("hex");

  const metadata = JSON.stringify({
    approvalId,
    purpose,
    authorizationMode: "campaign_registration",
    registrationClaimId,
    authorizedBy: adminUserId,
    campaignRequestId,
    authorityGeneration,
    campaignRunId,
    campaignMetadataVersion: 2,
    reconciliationRequired: true,
  });

  const assertExecution = () => {
    signal?.throwIfAborted();

    if (!campaignRegistrationEnabled()) {
      throw new Error("CAMPAIGN_EXECUTION_DISABLED");
    }
  };

  signal?.throwIfAborted();

  const receipt = await withSkipperCommercialDb(
    db => db.transaction(async transaction => {
      assertExecution();

      const eligible =
        await inspectLockedSkipperCampaignReservationEligibility(
          transaction,
          reviewed,
          signal
        );

      signal?.throwIfAborted();

      if (!eligible) return null;

      if (
        eligible.campaignRunId !== campaignRunId ||
        eligible.campaignRequestId !== campaignRequestId ||
        eligible.authorityGeneration !== authorityGeneration ||
        eligible.registrationClaimId !== registrationClaimId ||
        eligible.adminUserId !== adminUserId ||
        eligible.approvalId !== approvalId ||
        eligible.memberId !== memberId ||
        eligible.recipientEmail !== recipientEmail
      ) {
        throw new Error(
          "CAMPAIGN_RESERVATION_ELIGIBILITY_MISMATCH"
        );
      }

      assertExecution();

      // Insert only. Duplicate identities or uncertain
      // insert outcomes must never permit another send.
      const [inserted] = await transaction.execute(sql`
        INSERT INTO email_notifications (
          id,
          userId,
          recipientEmail,
          subject,
          body,
          emailType,
          status,
          sentAt,
          metadata
        )
        VALUES (
          ${reservationId},
          ${memberId},
          ${recipientEmail},
          ${subject},
          ${bodyText},
          'SKIPPER_OUTREACH',
          'PENDING',
          NULL,
          ${metadata}
        )
      `);

      requireAffectedRow(
        inserted,
        "CAMPAIGN_RESERVATION_INSERT_UNCONFIRMED"
      );

      assertExecution();

      const [linked] = await transaction.execute(sql`
        UPDATE skipper_registration_outreach_queue q

        INNER JOIN marketplace_users member
          ON member.id = q.memberId

        INNER JOIN
          skipper_autonomous_correspondence_authorizations a
          ON BINARY a.authorityGeneration =
             BINARY q.authorityGeneration

        INNER JOIN email_notifications e
          ON BINARY e.id = BINARY ${reservationId}
          AND e.userId = q.memberId

        SET q.reservationId = ${reservationId}

        WHERE q.memberId = ${memberId}

          AND BINARY q.campaignRunId =
              BINARY ${campaignRunId}

          AND BINARY q.campaignRequestId =
              BINARY ${campaignRequestId}

          AND BINARY q.authorityGeneration =
              BINARY ${authorityGeneration}

          AND BINARY q.claimId =
              BINARY ${registrationClaimId}

          AND q.status = 'processing'
          AND q.claimedAt IS NOT NULL
          AND q.claimedAt <= UTC_TIMESTAMP()
          AND q.completedAt IS NULL
          AND q.reservationId IS NULL
          AND q.dueAt <= UTC_TIMESTAMP()

          AND member.isApproved = 0

          AND BINARY member.email =
              BINARY ${recipientEmail}

          AND a.workflow = 'registration_outreach'
          AND a.authorityKind = 'campaign'
          AND a.authorizedBy = ${adminUserId}
          AND a.revokedAt IS NULL
          AND a.suspendedAt IS NULL
          AND a.authorizedAt <= UTC_TIMESTAMP()
          AND a.expiresAt > UTC_TIMESTAMP()

          AND BINARY e.recipientEmail =
              BINARY ${recipientEmail}

          AND e.emailType = 'SKIPPER_OUTREACH'
          AND e.status = 'PENDING'
          AND e.sentAt IS NULL

          AND CASE
            WHEN JSON_VALID(e.metadata) = 1 THEN

              BINARY JSON_UNQUOTE(JSON_EXTRACT(
                e.metadata, '$.campaignRunId'
              )) = BINARY ${campaignRunId}

              AND BINARY JSON_UNQUOTE(JSON_EXTRACT(
                e.metadata, '$.campaignRequestId'
              )) = BINARY ${campaignRequestId}

              AND BINARY JSON_UNQUOTE(JSON_EXTRACT(
                e.metadata, '$.authorityGeneration'
              )) = BINARY ${authorityGeneration}

              AND BINARY JSON_UNQUOTE(JSON_EXTRACT(
                e.metadata, '$.registrationClaimId'
              )) = BINARY ${registrationClaimId}

              AND BINARY JSON_UNQUOTE(JSON_EXTRACT(
                e.metadata, '$.approvalId'
              )) = BINARY ${approvalId}

              AND JSON_TYPE(JSON_EXTRACT(
                e.metadata, '$.authorizedBy'
              )) = 'INTEGER'

              AND JSON_UNQUOTE(JSON_EXTRACT(
                e.metadata, '$.authorizedBy'
              )) = ${String(adminUserId)}

              AND JSON_TYPE(JSON_EXTRACT(
                e.metadata, '$.campaignMetadataVersion'
              )) = 'INTEGER'

              AND JSON_UNQUOTE(JSON_EXTRACT(
                e.metadata, '$.campaignMetadataVersion'
              )) = '2'

              AND JSON_UNQUOTE(JSON_EXTRACT(
                e.metadata, '$.authorizationMode'
              )) = 'campaign_registration'

              AND JSON_UNQUOTE(JSON_EXTRACT(
                e.metadata, '$.purpose'
              )) = 'initial_outreach'

              AND JSON_TYPE(JSON_EXTRACT(
                e.metadata, '$.reconciliationRequired'
              )) = 'BOOLEAN'

              AND JSON_UNQUOTE(JSON_EXTRACT(
                e.metadata, '$.reconciliationRequired'
              )) = 'true'

            ELSE FALSE
          END
      `);

      requireAffectedRow(
        linked,
        "CAMPAIGN_RESERVATION_LINK_UNCONFIRMED"
      );

      assertExecution();

      return Object.freeze({
        reservationId,
        campaignRunId,
        campaignRequestId,
        authorityGeneration,
        registrationClaimId,
        memberId,
        campaignMetadataVersion: 2 as const,
      });
    }),
    signal
  );

  signal?.throwIfAborted();

  if (!receipt) return null;

  // Cancellation or disablement after commit cannot
  // be treated as permission to repeat the mutation.
  assertExecution();

  return Object.freeze({
    ...receipt,
    commitConfirmed: true as const,
    transmissionAuthorized: false as const,
  });
}
