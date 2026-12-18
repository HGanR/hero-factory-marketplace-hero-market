import "server-only";

import { randomUUID } from "node:crypto";

import type {
  RegistrationConnection
} from "@/lib/marketplace/registration";

const ELIGIBILITY = `
  AND v.consumedAt IS NULL
  AND v.revokedAt IS NULL
  AND v.expiresAt > UTC_TIMESTAMP()
  AND q.expiresAt > UTC_TIMESTAMP()
  AND q.encryptedToken IS NOT NULL
  AND BINARY q.recipientEmail = BINARY v.recipientEmail
  AND BINARY q.recipientEmail = BINARY p.recipientEmail
  AND BINARY q.recipientEmail = BINARY LOWER(TRIM(m.email))
  AND p.consentRecordedAt IS NOT NULL
  AND p.consentRecordedAt <= v.createdAt
  AND p.suppressedAt IS NULL
`;

const JOINS = `
  INNER JOIN skipper_email_verifications v
    ON v.memberId = q.memberId
  INNER JOIN marketplace_users m
    ON m.id = q.memberId
  INNER JOIN skipper_correspondence_preferences p
    ON p.memberId = q.memberId
`;

function enabled(): boolean {
  return (
    process.env.SKIPPER_EMAIL_VERIFICATION_ENABLED === "true" &&
    process.env.SKIPPER_VERIFICATION_DELIVERY_ENABLED === "true"
  );
}

function validMember(memberId: number): boolean {
  return Number.isSafeInteger(memberId) && memberId > 0;
}

function validClaim(claimId: string): boolean {
  return /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
    .test(claimId);
}

export async function listDueSkipperVerifications(
  db: RegistrationConnection
): Promise<number[]> {
  if (!enabled()) return [];

  const [rows] = await db.execute(
    `SELECT q.memberId
     FROM skipper_verification_outbox q
     ${JOINS}
     WHERE q.status = 'queued'
       AND q.claimId IS NULL
       ${ELIGIBILITY}
     ORDER BY q.createdAt ASC, q.memberId ASC
     LIMIT 10`
  );

  if (!Array.isArray(rows)) {
    throw new Error("Invalid verification candidates.");
  }

  return rows.map(row => Number(row.memberId))
    .filter(validMember);
}

export async function claimSkipperVerification(
  db: RegistrationConnection,
  memberId: number
): Promise<string | null> {
  if (!enabled() || !validMember(memberId)) {
    return null;
  }

  const claimId = randomUUID();

  const [result] = await db.execute(
    `UPDATE skipper_verification_outbox q
     ${JOINS}
     SET q.status = 'processing',
         q.claimId = ?,
         q.claimedAt = UTC_TIMESTAMP()
     WHERE q.memberId = ?
       AND q.status = 'queued'
       AND q.claimId IS NULL
       ${ELIGIBILITY}`,
    [claimId, memberId]
  );

  return result.affectedRows === 1
    ? claimId
    : null;
}

export async function loadOwnedSkipperVerification(
  db: RegistrationConnection,
  memberId: number,
  claimId: string
) {
  if (
    !enabled() ||
    !validMember(memberId) ||
    !validClaim(claimId)
  ) {
    return null;
  }

  const [rows] = await db.execute(
    `SELECT q.recipientEmail,
            q.encryptedToken,
            v.tokenHash
     FROM skipper_verification_outbox q
     ${JOINS}
     WHERE q.memberId = ?
       AND q.claimId = ?
       AND q.status = 'processing'
       ${ELIGIBILITY}
     LIMIT 2`,
    [memberId, claimId]
  );

  if (!Array.isArray(rows) || rows.length !== 1) {
    return null;
  }

  const row = rows[0];

  if (
    typeof row.recipientEmail !== "string" ||
    typeof row.encryptedToken !== "string" ||
    typeof row.tokenHash !== "string" ||
    !/^[a-f0-9]{64}$/.test(row.tokenHash)
  ) {
    throw new Error("Invalid owned verification.");
  }

  return {
    memberId,
    claimId,
    recipientEmail: row.recipientEmail as string,
    encryptedToken: row.encryptedToken as string,
    tokenHash: row.tokenHash as string,
  };
}

export async function finalizeSkipperVerification(
  db: RegistrationConnection,
  memberId: number,
  claimId: string,
  gmailMessageId: string,
  gmailThreadId: string
): Promise<boolean> {
  const providerId = /^[A-Za-z0-9_-]{1,191}$/;

  if (
    !validMember(memberId) ||
    !validClaim(claimId) ||
    !providerId.test(gmailMessageId) ||
    !providerId.test(gmailThreadId)
  ) {
    return false;
  }

  const [result] = await db.execute(
    `UPDATE skipper_verification_outbox
     SET status = 'sent',
         sentAt = UTC_TIMESTAMP(),
         gmailMessageId = ?,
         gmailThreadId = ?,
         encryptedToken = NULL
     WHERE memberId = ?
       AND claimId = ?
       AND status = 'processing'`,
    [
      gmailMessageId,
      gmailThreadId,
      memberId,
      claimId
    ]
  );

  return result.affectedRows === 1;
}

export async function reviewSkipperVerification(
  db: RegistrationConnection,
  memberId: number,
  claimId: string
): Promise<boolean> {
  if (
    !validMember(memberId) ||
    !validClaim(claimId)
  ) {
    return false;
  }

  const [result] = await db.execute(
    `UPDATE skipper_verification_outbox
     SET status = 'review',
         encryptedToken = NULL
     WHERE memberId = ?
       AND claimId = ?
       AND status = 'processing'`,
    [memberId, claimId]
  );

  return result.affectedRows === 1;
}
