import "server-only";
import { sql } from "drizzle-orm";
import { withSkipperCommercialDb } from "./skipper-commercial-db";

/** Only a future authorized delivery worker may call this.
 * Processing rows are deliberately never automatically reclaimed.
 */
export async function claimSkipperRegistrationOutreach(memberId: number): Promise<boolean> {
  if (process.env.SKIPPER_REGISTRATION_OUTREACH_QUEUE_ENABLED !== "true" ||
      process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED !== "true" ||
      !Number.isSafeInteger(memberId) || memberId <= 0) return false;
  const [result] = await withSkipperCommercialDb(db => db.execute(sql`
    UPDATE skipper_registration_outreach_queue q
    INNER JOIN marketplace_users m ON m.id = q.memberId
    SET q.status = 'processing'
    WHERE q.memberId = ${memberId}
      AND q.status = 'queued'
      AND q.dueAt <= UTC_TIMESTAMP()
  `));
  return (result as unknown as { affectedRows: number }).affectedRows === 1;
}

/** Uncertain outcomes require human reconciliation, never automatic retry. */
export async function markSkipperRegistrationOutreachForReview(memberId: number): Promise<void> {
  if (!Number.isSafeInteger(memberId) || memberId <= 0) throw new Error("Invalid member ID");
  await withSkipperCommercialDb(db => db.execute(sql`
    UPDATE skipper_registration_outreach_queue
    SET status = 'review'
    WHERE memberId = ${memberId} AND status = 'processing'
  `));
}

/** Finalize only when the existing executor persisted a matching accepted send. */
export async function finalizeSkipperRegistrationOutreach(memberId: number, reservationId: string): Promise<boolean> {
  if (!Number.isSafeInteger(memberId) || memberId <= 0 || typeof reservationId !== "string" || !reservationId.trim()) return false;
  const [result] = await withSkipperCommercialDb(db => db.execute(sql`
    UPDATE skipper_registration_outreach_queue q
    SET q.status = 'sent'
    WHERE q.memberId = ${memberId} AND q.status = 'processing'
      AND EXISTS (
        SELECT 1 FROM email_notifications e
        WHERE e.id = ${reservationId}
          AND e.userId = q.memberId
          AND e.emailType = 'SKIPPER_OUTREACH'
          AND e.status = 'SENT'
          AND e.sentAt IS NOT NULL
          AND JSON_VALID(e.metadata)
          AND JSON_UNQUOTE(JSON_EXTRACT(e.metadata, '$.purpose')) = 'initial_outreach'
          AND LENGTH(JSON_UNQUOTE(JSON_EXTRACT(e.metadata, '$.gmailMessageId'))) > 0
      )
  `));
  return (result as unknown as { affectedRows: number }).affectedRows === 1;
}
