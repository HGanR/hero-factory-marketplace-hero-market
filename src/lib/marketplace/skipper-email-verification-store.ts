import type { RegistrationConnection } from "@/lib/marketplace/registration";
import { enqueueSkipperRegistrationOutreach } from "@/lib/executive-agent/skipper-registration-outreach-queue";

import {
  createSkipperVerificationToken,
  hashSkipperVerificationToken,
} from "@/lib/marketplace/skipper-email-verification";

export const SKIPPER_EMAIL_CONSENT_VERSION =
  "skipper-email-consent-v1";

/**
 * Caller must supply an isolated database transaction.
 * Raw credentials must never be logged or returned
 * through the public registration API.
 */
export async function issueSkipperEmailVerification(
  db: RegistrationConnection,
  memberId: number,
  recipientEmail: string
) {
  if (
    !Number.isSafeInteger(memberId) ||
    memberId <= 0 ||
    typeof recipientEmail !== "string" ||
    recipientEmail.length > 254 ||
    recipientEmail !== recipientEmail.trim().toLowerCase() ||
    !/^[^\s@,;<>\x00-\x1f\x7f]+@[^\s@,;<>\x00-\x1f\x7f]+\.[^\s@,;<>\x00-\x1f\x7f]+$/.test(recipientEmail)
  ) {
    throw new Error("Invalid verification recipient.");
  }

  const credential = createSkipperVerificationToken();

  const [result] = await db.execute(
    `INSERT INTO skipper_email_verifications
      (memberId, recipientEmail, tokenHash,
       consentVersion, createdAt, expiresAt)
     SELECT m.id, p.recipientEmail, ?, ?,
       UTC_TIMESTAMP(),
       DATE_ADD(UTC_TIMESTAMP(), INTERVAL 24 HOUR)
     FROM marketplace_users m
     INNER JOIN skipper_correspondence_preferences p
       ON p.memberId = m.id
     WHERE m.id = ?
       AND BINARY LOWER(TRIM(m.email)) = BINARY ?
       AND BINARY p.recipientEmail = BINARY ?
       AND p.consentRecordedAt IS NOT NULL
       AND p.consentRecordedAt <= UTC_TIMESTAMP()
       AND p.suppressedAt IS NULL`,
    [
      credential.tokenHash,
      SKIPPER_EMAIL_CONSENT_VERSION,
      memberId,
      recipientEmail,
      recipientEmail,
    ]
  );

  if (result.affectedRows !== 1) {
    throw new Error("Verification issuance unavailable.");
  }

  return {
    token: credential.token,
    expiresAt: credential.expiresAt,
  };
}

/**
 * Must execute inside one database transaction.
 * Caller must roll back if any database operation throws.
 * This function does not send email or grant account access.
 */
export async function redeemSkipperEmailVerification(
  db: RegistrationConnection,
  token: string
): Promise<boolean> {
  if (
    typeof token !== "string" ||
    !/^[a-f0-9]{64}$/.test(token)
  ) {
    return false;
  }

  const tokenHash = hashSkipperVerificationToken(token);

  const [rows] = await db.execute(
    `SELECT v.memberId
     FROM skipper_email_verifications v
     INNER JOIN marketplace_users m
       ON m.id = v.memberId
     INNER JOIN skipper_correspondence_preferences p
       ON p.memberId = v.memberId
     WHERE v.tokenHash = ?
       AND v.consumedAt IS NULL
       AND v.revokedAt IS NULL
       AND v.createdAt <= UTC_TIMESTAMP()
       AND v.expiresAt > UTC_TIMESTAMP()
       AND v.consentVersion = ?
       AND BINARY v.recipientEmail =
           BINARY LOWER(TRIM(m.email))
       AND BINARY p.recipientEmail =
           BINARY v.recipientEmail
       AND p.consentRecordedAt IS NOT NULL
       AND p.consentRecordedAt <= v.createdAt
       AND p.suppressedAt IS NULL
     FOR UPDATE`,
    [tokenHash, SKIPPER_EMAIL_CONSENT_VERSION]
  );

  if (!Array.isArray(rows) || rows.length !== 1) {
    return false;
  }

  const memberId = Number(rows[0].memberId);

  if (!Number.isSafeInteger(memberId) || memberId <= 0) {
    throw new Error("Invalid verification member.");
  }

  const [claimed] = await db.execute(
    `UPDATE skipper_email_verifications
     SET consumedAt = UTC_TIMESTAMP()
     WHERE memberId = ?
       AND tokenHash = ?
       AND consumedAt IS NULL
       AND revokedAt IS NULL
       AND expiresAt > UTC_TIMESTAMP()`,
    [memberId, tokenHash]
  );

  if (claimed.affectedRows !== 1) {
    return false;
  }

  const [enrolled] = await db.execute(
    `INSERT INTO skipper_autonomous_correspondence_enrollments
       (memberId, recipientEmail, enrolledAt,
        consentRecordedAt, consentVersion, revokedAt)
     SELECT v.memberId, v.recipientEmail,
       UTC_TIMESTAMP(), p.consentRecordedAt,
       v.consentVersion, NULL
     FROM skipper_email_verifications v
     INNER JOIN skipper_correspondence_preferences p
       ON p.memberId = v.memberId
     INNER JOIN marketplace_users m
       ON m.id = v.memberId
     WHERE v.memberId = ?
       AND v.tokenHash = ?
       AND v.consumedAt IS NOT NULL
       AND v.revokedAt IS NULL
       AND p.suppressedAt IS NULL
       AND p.consentRecordedAt IS NOT NULL
       AND p.consentRecordedAt <= v.createdAt
       AND BINARY p.recipientEmail =
           BINARY v.recipientEmail
       AND BINARY LOWER(TRIM(m.email)) =
           BINARY v.recipientEmail`,
    [memberId, tokenHash]
  );

  if (enrolled.affectedRows !== 1) {
    throw new Error("Verified enrollment failed.");
  }

  // Queue only after the verified enrollment is written in the same transaction.
  // The existing queue insert is idempotent and never resets an earlier send.
  if (process.env.SKIPPER_REGISTRATION_OUTREACH_QUEUE_ENABLED === "true") {
    await enqueueSkipperRegistrationOutreach(db, memberId);
  }

  return true;
}
