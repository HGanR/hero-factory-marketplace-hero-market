import "server-only";

import type {
  RegistrationConnection
} from "@/lib/marketplace/registration";

export const SKIPPER_VERIFICATION_STALE_MINUTES = 15;

function affectedRows(result: unknown): number {
  const count = (
    result as { affectedRows?: number }
  )?.affectedRows;

  if (
    typeof count !== "number" ||
    !Number.isSafeInteger(count) ||
    count < 0
  ) {
    throw new Error("Recovery result unavailable.");
  }

  return count;
}

/**
 * Internal maintenance operation.
 * Never sends email or requeues interrupted transmissions.
 * Execute through an authorized background maintenance job.
 */
export async function recoverSkipperVerificationDelivery(
  db: RegistrationConnection,
  signal?: AbortSignal
) {
  const summary = {
    review: 0,
    expired: 0,
    cancelled: 0,
    credentialsCleared: 0
  };

  signal?.throwIfAborted();

  const [stale] = await db.execute(
    `UPDATE skipper_verification_outbox
     SET status = 'review',
         encryptedToken = NULL
     WHERE status = 'processing'
       AND (
         claimedAt IS NULL
         OR claimedAt <= DATE_SUB(
           UTC_TIMESTAMP(), INTERVAL 15 MINUTE
         )
       )`
  );

  summary.review = affectedRows(stale);

  signal?.throwIfAborted();

  const [expired] = await db.execute(
    `UPDATE skipper_verification_outbox
     SET status = 'expired',
         encryptedToken = NULL
     WHERE status = 'queued'
       AND expiresAt <= UTC_TIMESTAMP()`
  );

  summary.expired = affectedRows(expired);

  signal?.throwIfAborted();

  const [cancelled] = await db.execute(
    `UPDATE skipper_verification_outbox q
     LEFT JOIN skipper_email_verifications v
       ON v.memberId = q.memberId
     LEFT JOIN marketplace_users m
       ON m.id = q.memberId
     LEFT JOIN skipper_correspondence_preferences p
       ON p.memberId = q.memberId
     SET q.status = 'cancelled',
         q.encryptedToken = NULL
     WHERE q.status = 'queued'
       AND (
         v.memberId IS NULL
         OR m.id IS NULL
         OR p.memberId IS NULL
         OR v.consumedAt IS NOT NULL
         OR v.revokedAt IS NOT NULL
         OR v.expiresAt <= UTC_TIMESTAMP()
         OR p.suppressedAt IS NOT NULL
         OR p.consentRecordedAt IS NULL
         OR p.consentRecordedAt > v.createdAt
         OR q.encryptedToken IS NULL
         OR q.recipientEmail IS NULL
         OR v.recipientEmail IS NULL
         OR p.recipientEmail IS NULL
         OR m.email IS NULL
         OR BINARY q.recipientEmail <>
            BINARY v.recipientEmail
         OR BINARY q.recipientEmail <>
            BINARY p.recipientEmail
         OR BINARY q.recipientEmail <>
            BINARY LOWER(TRIM(m.email))
       )`
  );

  summary.cancelled = affectedRows(cancelled);

  signal?.throwIfAborted();

  const [cleared] = await db.execute(
    `UPDATE skipper_verification_outbox
     SET encryptedToken = NULL
     WHERE encryptedToken IS NOT NULL
       AND status IN (
         'sent', 'review', 'expired', 'cancelled'
       )`
  );

  summary.credentialsCleared = affectedRows(cleared);

  return summary;
}
