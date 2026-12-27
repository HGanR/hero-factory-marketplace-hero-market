import "server-only";

import { sql } from "drizzle-orm";

type OriginTransaction = {
  execute(
    query: ReturnType<typeof sql>
  ): Promise<unknown>;
};

export type LegacyCampaignOriginEvidence =
  Readonly<{
    providerThreadId: string;
    disposition:
      | "campaign_or_ambiguous"
      | "no_campaign_origin_found";
    checkedInTransaction: true;
    commitConfirmed: false;
    ownershipAuthorized: false;
    persistenceAuthorized: false;
    replyAuthorized: false;
    notificationAuthorized: false;
    transmissionAuthorized: false;
    ownershipReleaseAllowed: false;
  }>;

const PROVIDER_ID = /^[A-Za-z0-9_-]{1,191}$/;

/**
 * Inspect historical campaign origin before legacy
 * correspondence acquires shared message ownership.
 *
 * Campaign expiration or revocation does not convert
 * campaign correspondence into legacy correspondence.
 *
 * A negative lookup does not independently establish
 * legacy ownership or persistence authority.
 */
export async function inspectSkipperLegacyCampaignOrigin(
  transaction: OriginTransaction,
  providerThreadId: string,
  signal: AbortSignal
): Promise<LegacyCampaignOriginEvidence> {
  signal.throwIfAborted();

  if (
    typeof providerThreadId !== "string" ||
    providerThreadId.length === 0 ||
    providerThreadId.length > 191 ||
    !PROVIDER_ID.test(providerThreadId)
  ) {
    throw new Error("INVALID_LEGACY_CAMPAIGN_ORIGIN");
  }

  const attempts = await transaction.execute(sql`
    SELECT reservationId
    FROM skipper_campaign_transmission_attempts
    WHERE BINARY providerThreadId =
      BINARY ${providerThreadId}
    LIMIT 1
    FOR UPDATE
  `);

  signal.throwIfAborted();

  const attemptRows = Array.isArray(attempts)
    ? attempts[0]
    : null;

  if (
    !Array.isArray(attemptRows) ||
    attemptRows.length > 1
  ) {
    throw new Error(
      "LEGACY_CAMPAIGN_ORIGIN_UNCONFIRMED"
    );
  }

  let blocked = attemptRows.length !== 0;

  if (!blocked) {
    const notifications = await transaction.execute(sql`
      SELECT id
      FROM email_notifications
      WHERE emailType = 'SKIPPER_OUTREACH'
        AND BINARY (
          CASE
            WHEN JSON_VALID(metadata)
            THEN JSON_UNQUOTE(
              JSON_EXTRACT(
                metadata,
                '$.gmailThreadId'
              )
            )
            ELSE NULL
          END
        ) = BINARY ${providerThreadId}
        AND NOT (
          COALESCE(
            CASE
              WHEN JSON_VALID(metadata)
              THEN (
                BINARY JSON_UNQUOTE(
                  JSON_EXTRACT(
                    metadata,
                    '$.authorizationMode'
                  )
                ) IN (
                  'standing_registration',
                  'individual_approval',
                  'standing_incoming_reply'
                )
                AND JSON_CONTAINS_PATH(
                  metadata,
                  'one',
                  '$.campaignRequestId',
                  '$.authorityGeneration',
                  '$.campaignRunId',
                  '$.campaignMetadataVersion',
                  '$.transmissionAttemptId'
                ) = 0
              )
              ELSE 0
            END,
            0
          ) = 1
        )
      LIMIT 1
      FOR UPDATE
    `);

    signal.throwIfAborted();

    const notificationRows =
      Array.isArray(notifications)
        ? notifications[0]
        : null;

    if (
      !Array.isArray(notificationRows) ||
      notificationRows.length > 1
    ) {
      throw new Error(
        "LEGACY_CAMPAIGN_ORIGIN_UNCONFIRMED"
      );
    }

    blocked = notificationRows.length !== 0;
  }

  signal.throwIfAborted();

  return Object.freeze({
    providerThreadId,
    disposition: blocked
      ? "campaign_or_ambiguous" as const
      : "no_campaign_origin_found" as const,
    checkedInTransaction: true as const,
    commitConfirmed: false as const,
    ownershipAuthorized: false as const,
    persistenceAuthorized: false as const,
    replyAuthorized: false as const,
    notificationAuthorized: false as const,
    transmissionAuthorized: false as const,
    ownershipReleaseAllowed: false as const,
  });
}
