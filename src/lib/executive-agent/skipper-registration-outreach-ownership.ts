import "server-only";

import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { withSkipperCommercialDb } from "./skipper-commercial-db";

function validMember(memberId: number): boolean {
  return Number.isSafeInteger(memberId) && memberId > 0;
}

function validClaim(claimId: string): boolean {
  return typeof claimId === "string" &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
      .test(claimId);
}

function affected(result: unknown): number {
  return (result as { affectedRows?: number })
    ?.affectedRows ?? 0;
}

export async function acquireSkipperRegistrationClaim(
  memberId: number,
  signal?: AbortSignal
): Promise<string | null> {
  if (
    !validMember(memberId) ||
    process.env.SKIPPER_REGISTRATION_OUTREACH_QUEUE_ENABLED !== "true" ||
    process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED !== "true"
  ) return null;

  signal?.throwIfAborted();

  const claimId = randomUUID();

  const [result] = await withSkipperCommercialDb(
    db => db.execute(sql`
      UPDATE skipper_registration_outreach_queue q
      INNER JOIN marketplace_users m
        ON m.id = q.memberId
      SET q.status = 'processing',
          q.claimId = ${claimId},
          q.claimedAt = UTC_TIMESTAMP()
      WHERE q.memberId = ${memberId}
        AND q.status = 'queued'
        AND q.dueAt <= UTC_TIMESTAMP()
        AND q.claimId IS NULL
        AND q.reservationId IS NULL
        AND q.authorityGeneration IS NULL
        AND q.campaignRequestId IS NULL
    `),
    signal
  );

  return affected(result) === 1 ? claimId : null;
}

export async function assertSkipperRegistrationClaim(
  memberId: number,
  claimId: string,
  recipientEmail: string,
  signal?: AbortSignal
): Promise<void> {
  if (
    !validMember(memberId) ||
    !validClaim(claimId) ||
    typeof recipientEmail !== "string" ||
    recipientEmail.length > 254 ||
    !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/
      .test(recipientEmail)
  ) {
    throw new Error("Invalid registration claim.");
  }

  const [rows] = await withSkipperCommercialDb(
    db => db.execute(sql`
      SELECT q.memberId
      FROM skipper_registration_outreach_queue q
      INNER JOIN marketplace_users m
        ON m.id = q.memberId
      WHERE q.memberId = ${memberId}
        AND q.claimId = ${claimId}
        AND q.status = 'processing'
        AND q.claimedAt IS NOT NULL
        AND q.dueAt <= UTC_TIMESTAMP()
        AND BINARY m.email = ${recipientEmail}
      LIMIT 2
    `),
    signal
  );

  if (!Array.isArray(rows) || rows.length !== 1) {
    throw new Error("Registration claim ownership lost.");
  }
}

export async function reviewOwnedSkipperRegistrationClaim(
  memberId: number,
  claimId: string
): Promise<void> {
  if (!validMember(memberId) || !validClaim(claimId)) {
    throw new Error("Invalid registration claim.");
  }

  const [result] = await withSkipperCommercialDb(
    db => db.execute(sql`
      UPDATE skipper_registration_outreach_queue
      SET status = 'review',
          completedAt = UTC_TIMESTAMP()
      WHERE memberId = ${memberId}
        AND claimId = ${claimId}
        AND status = 'processing'
        AND campaignRequestId IS NULL
    `)
  );

  if (affected(result) !== 1) {
    throw new Error("Registration review ownership lost.");
  }
}

export async function finalizeOwnedSkipperRegistrationClaim(
  memberId: number,
  claimId: string,
  reservationId: string
): Promise<boolean> {
  if (
    !validMember(memberId) ||
    !validClaim(claimId) ||
    !/^skipper-[a-f0-9]{64}$/.test(reservationId)
  ) return false;

  const [result] = await withSkipperCommercialDb(
    db => db.execute(sql`
      UPDATE skipper_registration_outreach_queue q
      SET q.status = 'sent',
          q.completedAt = UTC_TIMESTAMP()
      WHERE q.memberId = ${memberId}
        AND q.claimId = ${claimId}
        AND q.reservationId = ${reservationId}
        AND q.status = 'processing'
        AND q.campaignRequestId IS NULL
        AND EXISTS (
          SELECT 1
          FROM email_notifications e
          INNER JOIN marketplace_users m
            ON m.id = q.memberId
          WHERE e.id = q.reservationId
            AND e.userId = q.memberId
            AND BINARY e.recipientEmail = BINARY m.email
            AND e.emailType = 'SKIPPER_OUTREACH'
            AND e.status = 'SENT'
            AND e.sentAt IS NOT NULL
            AND JSON_VALID(e.metadata)
            AND JSON_UNQUOTE(JSON_EXTRACT(
              e.metadata, '$.purpose'
            )) = 'initial_outreach'
            AND JSON_UNQUOTE(JSON_EXTRACT(
              e.metadata, '$.authorizationMode'
            )) = 'standing_registration'
            AND JSON_UNQUOTE(JSON_EXTRACT(
              e.metadata, '$.registrationClaimId'
            )) = ${claimId}
            AND LENGTH(JSON_UNQUOTE(JSON_EXTRACT(
              e.metadata, '$.gmailMessageId'
            ))) > 0
        )
    `)
  );

  return affected(result) === 1;
}
