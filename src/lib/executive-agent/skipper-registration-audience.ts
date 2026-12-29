import "server-only";

import { sql } from "drizzle-orm";
import { withSkipperCommercialDb } from "./skipper-commercial-db";
import { decodeRegistrationBase, decodeRegistrationPreflight } from "./skipper-registration-audience-evidence";
import type { RegistrationAudienceCounts } from "./skipper-registration-audience-types";

/**
 * Shared read-only audience for the registration HUD and conversational preflight.
 * marketplace_users.isApproved = 0 is the Admin Pending Accounts predicate.
 * No addresses, identities, enrollments, or delivery permissions are returned.
 */
export async function readRegistrationAudienceCounts(signal?: AbortSignal): Promise<RegistrationAudienceCounts> {
  const base = await withSkipperCommercialDb(async db => {
    const [baseRows] = await db.execute(sql`
      SELECT COUNT(*) AS total,
        COUNT(CASE WHEN createdAt >= UTC_DATE() AND createdAt < UTC_DATE() + INTERVAL 1 DAY THEN 1 END) AS today,
        COUNT(CASE WHEN isApproved = 0 THEN 1 END) AS pending
      FROM marketplace_users
    `);
    signal?.throwIfAborted();
    return decodeRegistrationBase(baseRows, new Date().toISOString());
  }, signal);
  // Counts for the account registry must not depend on optional correspondence
  // tables or on the outreach preflight connection remaining available.
  try {
    return await withSkipperCommercialDb(async db => {
      const [rows] = await db.execute(sql`
        SELECT COUNT(DISTINCT m.id) AS pending,
          COUNT(DISTINCT CASE WHEN
            p.memberId IS NOT NULL
            AND NOT EXISTS (
              SELECT 1 FROM skipper_autonomous_correspondence_enrollments revoked
              WHERE revoked.memberId = m.id AND revoked.revokedAt IS NOT NULL
            )
            AND NOT EXISTS (
              SELECT 1 FROM marketplace_users duplicateMember
              WHERE duplicateMember.id <> m.id
                AND BINARY LOWER(TRIM(duplicateMember.email)) = BINARY p.recipientEmail
            )
            AND NOT EXISTS (
              SELECT 1 FROM email_notifications n
              WHERE (n.userId = m.id OR BINARY LOWER(TRIM(n.recipientEmail)) = BINARY LOWER(TRIM(m.email)))
                AND (n.status = 'BOUNCED' OR (n.emailType = 'SKIPPER_OUTREACH'))
            )
            THEN m.id END) AS consentEligible,
          COUNT(DISTINCT CASE WHEN
            p.memberId IS NOT NULL
            AND NOT EXISTS (
              SELECT 1 FROM skipper_autonomous_correspondence_enrollments revoked
              WHERE revoked.memberId = m.id AND revoked.revokedAt IS NOT NULL
            )
            AND NOT EXISTS (
              SELECT 1 FROM marketplace_users duplicateMember
              WHERE duplicateMember.id <> m.id
                AND BINARY LOWER(TRIM(duplicateMember.email)) = BINARY p.recipientEmail
            )
            AND q.status = 'queued' AND q.claimId IS NULL AND q.reservationId IS NULL
            AND q.authorityGeneration IS NULL AND q.createdAt >= p.consentRecordedAt AND q.dueAt <= UTC_TIMESTAMP()
            AND NOT EXISTS (
              SELECT 1 FROM email_notifications n
              WHERE (n.userId = m.id OR BINARY LOWER(TRIM(n.recipientEmail)) = BINARY LOWER(TRIM(m.email)))
                AND (n.status = 'BOUNCED' OR (n.emailType = 'SKIPPER_OUTREACH'))
            )
            THEN m.id END) AS queuedEligible
        FROM marketplace_users m
        LEFT JOIN skipper_correspondence_preferences p ON p.memberId = m.id
          AND p.suppressedAt IS NULL AND p.consentRecordedAt IS NOT NULL
          AND p.consentRecordedAt <= UTC_TIMESTAMP()
          AND BINARY p.recipientEmail = BINARY m.email
          AND BINARY p.recipientEmail = BINARY LOWER(TRIM(p.recipientEmail))
          AND CHAR_LENGTH(p.recipientEmail) BETWEEN 3 AND 254
          AND p.recipientEmail REGEXP
            '^[a-z0-9.!#$%&''*+/=?^_\`{|}~-]+@[a-z0-9.-]+[.][a-z]{2,63}$'
        LEFT JOIN skipper_registration_outreach_queue q ON q.memberId = m.id
        WHERE m.isApproved = 0
      `);
      signal?.throwIfAborted();
      const [incoming] = await db.execute(sql`
        SELECT COUNT(DISTINCT i.id) AS matchedResponses
        FROM skipper_incoming_correspondence i
        JOIN marketplace_users m ON m.id = i.memberId
        JOIN email_notifications n ON n.id = i.outboundNotificationId AND n.userId = i.memberId
          AND BINARY LOWER(TRIM(n.recipientEmail)) = BINARY i.senderEmail
          AND n.emailType = 'SKIPPER_OUTREACH' AND n.status = 'SENT'
        WHERE m.isApproved = 0 AND i.classification = 'THREAD_ADDRESS_MATCH'
          AND BINARY LOWER(TRIM(m.email)) = BINARY i.senderEmail
          AND CASE WHEN JSON_VALID(n.metadata) THEN JSON_UNQUOTE(JSON_EXTRACT(n.metadata, '$.gmailThreadId')) ELSE NULL END = i.gmailThreadId
      `);
      const [sent] = await db.execute(sql`
        SELECT COUNT(DISTINCT m.id) AS contacted
        FROM marketplace_users m
        JOIN email_notifications n ON (n.userId = m.id OR BINARY LOWER(TRIM(n.recipientEmail)) = BINARY LOWER(TRIM(m.email)))
        WHERE m.isApproved = 0 AND n.emailType = 'SKIPPER_OUTREACH' AND n.status = 'SENT'
      `);
      signal?.throwIfAborted();
      return decodeRegistrationPreflight(base, rows, incoming, sent);
    }, signal);
  } catch {
    signal?.throwIfAborted();
    return decodeRegistrationPreflight(base, null, null, null);
  }
}
