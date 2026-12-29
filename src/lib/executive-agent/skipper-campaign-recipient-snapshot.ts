import "server-only";

import { sql } from "drizzle-orm";

import {
  isSkipperAuthorityGeneration
} from "./skipper-authority-generation";

import {
  parseSkipperDatabaseInteger
} from "./skipper-database-integer";

type CampaignTransaction = {
  execute(query: ReturnType<typeof sql>): Promise<unknown>;
};

export type CampaignRecipientSnapshot = Readonly<{
  requestId: string;
  authorityGeneration: string;
  recipientCount: number;
}>;

/**
 * Capture eligible pending recipients inside the
 * original governance transaction.
 *
 * Does not claim queue entries, transmit messages,
 * approve accounts, or authorize correspondence.
 *
 * The caller must roll back on any failure.
 */
export async function snapshotSkipperPendingRecipients(
  tx: CampaignTransaction,
  requestId: string,
  authorityGeneration: string,
  signal?: AbortSignal
): Promise<CampaignRecipientSnapshot> {
  signal?.throwIfAborted();

  if (
    !isSkipperAuthorityGeneration(requestId) ||
    !isSkipperAuthorityGeneration(authorityGeneration) ||
    requestId === authorityGeneration
  ) {
    throw new Error("INVALID_CAMPAIGN_RECIPIENT_CONTEXT");
  }

  const context = await tx.execute(sql`
    SELECT
      s.requestId,
      b.authorityGeneration
    FROM skipper_campaign_scopes s
    INNER JOIN skipper_campaign_authority_bindings b
      ON b.requestId = s.requestId
    INNER JOIN skipper_autonomous_correspondence_authorizations a
      ON a.authorityGeneration = b.authorityGeneration
    INNER JOIN skipper_governance_requests g
      ON g.requestId = s.requestId
    WHERE s.requestId = ${requestId}
      AND b.authorityGeneration = ${authorityGeneration}
      AND (
        (s.fingerprintVersion = 2 AND s.specialistConsultationEnabled IS NULL)
        OR (s.fingerprintVersion = 3
          AND s.specialistConsultationEnabled IS NOT NULL
          AND s.specialistConsultationEnabled IN (0, 1))
      )
      AND s.audience = 'pending_accounts'
      AND a.workflow = 'registration_outreach'
      AND a.authorityKind = 'campaign'
      AND a.authorizedBy = s.adminUserId
      AND a.revokedAt IS NULL
      AND a.suspendedAt IS NULL
      AND a.authorizedAt <= UTC_TIMESTAMP()
      AND a.expiresAt > UTC_TIMESTAMP()
      AND g.status = 'pending'
      AND g.action = 'grant'
      AND g.workflow = 'registration_outreach'
      AND g.adminUserId = s.adminUserId
      AND g.requestFingerprint = s.requestFingerprint
    LIMIT 2
    FOR UPDATE
  `);

  signal?.throwIfAborted();

  if (
    !Array.isArray(context) ||
    !Array.isArray(context[0]) ||
    context[0].length !== 1 ||
    context[0][0]?.requestId !== requestId ||
    context[0][0]?.authorityGeneration !== authorityGeneration
  ) {
    throw new Error("CAMPAIGN_RECIPIENT_CONTEXT_UNAVAILABLE");
  }

  // Lock and verify the durable completion marker.
  // Zero recipients still constitutes a completed snapshot.
  const completion = await tx.execute(sql`
    SELECT requestId
    FROM skipper_campaign_recipient_snapshots
    WHERE requestId = ${requestId}
    LIMIT 2
    FOR UPDATE
  `);

  signal?.throwIfAborted();

  if (
    !Array.isArray(completion) ||
    !Array.isArray(completion[0]) ||
    completion[0].length !== 0
  ) {
    throw new Error("CAMPAIGN_RECIPIENT_SNAPSHOT_EXISTS");
  }

  // A snapshot is insert-only. Never replace or
  // silently expand an existing recipient population.
  const existing = await tx.execute(sql`
    SELECT memberId
    FROM skipper_campaign_recipients
    WHERE requestId = ${requestId}
    LIMIT 1
    FOR UPDATE
  `);

  signal?.throwIfAborted();

  if (
    !Array.isArray(existing) ||
    !Array.isArray(existing[0]) ||
    existing[0].length !== 0
  ) {
    throw new Error("CAMPAIGN_RECIPIENT_SNAPSHOT_EXISTS");
  }

  const insertion = await tx.execute(sql`
    INSERT INTO skipper_campaign_recipients (
      requestId,
      memberId,
      recipientEmail,
      selectedAt
    )
    SELECT DISTINCT
      ${requestId},
      m.id,
      p.recipientEmail,
      UTC_TIMESTAMP()
    FROM marketplace_users m
    INNER JOIN skipper_correspondence_preferences p
      ON p.memberId = m.id
    WHERE m.isApproved = 0
      AND p.suppressedAt IS NULL
      AND p.consentRecordedAt IS NOT NULL
      AND p.consentRecordedAt <= UTC_TIMESTAMP()
      AND BINARY m.email = BINARY p.recipientEmail
      AND NOT EXISTS (
        SELECT 1 FROM skipper_autonomous_correspondence_enrollments revoked
        WHERE revoked.memberId = m.id AND revoked.revokedAt IS NOT NULL
      )
      AND NOT EXISTS (
        SELECT 1 FROM marketplace_users duplicateMember
        WHERE duplicateMember.id <> m.id
          AND BINARY LOWER(TRIM(duplicateMember.email)) = BINARY p.recipientEmail
      )
      AND CHAR_LENGTH(p.recipientEmail) BETWEEN 3 AND 254
      AND p.recipientEmail REGEXP
          '^[a-z0-9.!#$%&''*+/=?^_\`{|}~-]+@[a-z0-9.-]+[.][a-z]{2,63}$'

      AND BINARY p.recipientEmail =
          BINARY LOWER(TRIM(p.recipientEmail))
      AND NOT EXISTS (
        SELECT 1
        FROM email_notifications n
        WHERE (
          n.userId = m.id
          OR BINARY LOWER(TRIM(n.recipientEmail)) =
             BINARY p.recipientEmail
        )
        AND (
          n.status = 'BOUNCED'
          OR (
            n.emailType = 'SKIPPER_OUTREACH'
          )
        )
      )
      AND NOT EXISTS (
        SELECT 1
        FROM skipper_registration_outreach_queue q
        WHERE q.memberId = m.id
          AND (
            q.status <> 'queued'
            OR q.claimId IS NOT NULL
            OR q.reservationId IS NOT NULL
            OR q.authorityGeneration IS NOT NULL
          OR q.campaignRequestId IS NOT NULL
            OR q.createdAt < p.consentRecordedAt
          )
      )
  `);

  signal?.throwIfAborted();

  const inserted = Array.isArray(insertion)
    ? parseSkipperDatabaseInteger(insertion[0]?.affectedRows)
    : NaN;

  if (
    !Number.isSafeInteger(inserted) ||
    inserted < 0
  ) {
    throw new Error("CAMPAIGN_RECIPIENT_INSERT_UNCONFIRMED");
  }

  const readback = await tx.execute(sql`
    SELECT COUNT(*) AS recipientCount
    FROM skipper_campaign_recipients
    WHERE requestId = ${requestId}
  `);

  signal?.throwIfAborted();

  if (
    !Array.isArray(readback) ||
    !Array.isArray(readback[0]) ||
    readback[0].length !== 1
  ) {
    throw new Error("CAMPAIGN_RECIPIENT_READBACK_UNAVAILABLE");
  }

  const recipientCount = parseSkipperDatabaseInteger(
    readback[0][0]?.recipientCount
  );

  if (
    !Number.isSafeInteger(recipientCount) ||
    recipientCount < 0 ||
    recipientCount !== inserted
  ) {
    throw new Error("CAMPAIGN_RECIPIENT_COUNT_MISMATCH");
  }

  const completed = await tx.execute(sql`
    INSERT INTO skipper_campaign_recipient_snapshots (
      requestId,
      initialAuthorityGeneration,
      recipientCount,
      completedAt
    )
    VALUES (
      ${requestId},
      ${authorityGeneration},
      ${recipientCount},
      UTC_TIMESTAMP()
    )
  `);

  signal?.throwIfAborted();

  if (
    !Array.isArray(completed) ||
    completed[0]?.affectedRows !== 1
  ) {
    throw new Error("CAMPAIGN_SNAPSHOT_COMPLETION_UNCONFIRMED");
  }

  const marker = await tx.execute(sql`
    SELECT
      requestId,
      initialAuthorityGeneration,
      recipientCount
    FROM skipper_campaign_recipient_snapshots
    WHERE requestId = ${requestId}
    LIMIT 2
    FOR UPDATE
  `);

  signal?.throwIfAborted();

  if (
    !Array.isArray(marker) ||
    !Array.isArray(marker[0]) ||
    marker[0].length !== 1 ||
    marker[0][0]?.requestId !== requestId ||
    marker[0][0]?.initialAuthorityGeneration !== authorityGeneration ||
    parseSkipperDatabaseInteger(
      marker[0][0]?.recipientCount
    ) !== recipientCount
  ) {
    throw new Error("CAMPAIGN_SNAPSHOT_COMPLETION_MISMATCH");
  }

  return Object.freeze({
    requestId,
    authorityGeneration,
    recipientCount
  });
}
