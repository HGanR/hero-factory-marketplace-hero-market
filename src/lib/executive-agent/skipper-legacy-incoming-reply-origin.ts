import "server-only";

import { sql, type SQL } from "drizzle-orm";

/**
 * Only recognized legacy delivery metadata may authorize
 * the legacy incoming-reply path.
 *
 * Missing, malformed or campaign-specific metadata
 * cannot establish legacy authority.
 */
export function recognizedLegacyMetadata(metadata: SQL): SQL {
  return sql`
    COALESCE(
      CASE
        WHEN JSON_VALID(${metadata})
        THEN (
          BINARY JSON_UNQUOTE(
            JSON_EXTRACT(
              ${metadata},
              '$.authorizationMode'
            )
          ) IN (
            'standing_registration',
            'individual_approval',
            'standing_incoming_reply'
          )

          AND JSON_CONTAINS_PATH(
            ${metadata},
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
  `;
}

/**
 * SQL predicate for the existing pilot reply workflow.
 *
 * Required caller aliases:
 *   i = skipper_incoming_correspondence
 *   e = email_notifications associated with i
 *
 * Reject campaign-associated notifications and mixed
 * campaign/legacy threads, regardless of which outbound
 * notification was chosen during inbox association.
 *
 * This does not grant reply authority, mutate storage,
 * access Gmail, or authorize a campaign transmission.
 */
export function skipperLegacyIncomingReplyOriginSql(): SQL {
  return sql`
    e.id = i.outboundNotificationId

    AND e.userId = i.memberId

    AND BINARY LOWER(TRIM(e.recipientEmail)) =
        BINARY i.senderEmail

    AND e.emailType = 'SKIPPER_OUTREACH'
    AND e.status = 'SENT'

    AND BINARY (
      CASE
        WHEN JSON_VALID(e.metadata)
        THEN JSON_UNQUOTE(
          JSON_EXTRACT(
            e.metadata,
            '$.gmailThreadId'
          )
        )
        ELSE NULL
      END
    ) = BINARY i.gmailThreadId

    AND ${recognizedLegacyMetadata(sql`e.metadata`)}

    AND NOT EXISTS (
      SELECT 1
      FROM email_notifications history

      WHERE history.emailType = 'SKIPPER_OUTREACH'
        AND history.status = 'SENT'

        AND BINARY (
          CASE
            WHEN JSON_VALID(history.metadata)
            THEN JSON_UNQUOTE(
              JSON_EXTRACT(
                history.metadata,
                '$.gmailThreadId'
              )
            )
            ELSE NULL
          END
        ) = BINARY i.gmailThreadId

        AND NOT (
          ${recognizedLegacyMetadata(
            sql`history.metadata`
          )}
        )
    )

    AND NOT EXISTS (
      SELECT 1
      FROM skipper_campaign_transmission_attempts campaignAttempt

      WHERE BINARY campaignAttempt.providerThreadId =
            BINARY i.gmailThreadId
    )
  `;
}
