import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";

/** Only a future authorized delivery worker may call this.
 * Processing rows are deliberately never automatically reclaimed.
 */
export async function claimSkipperRegistrationOutreach(memberId: number): Promise<boolean> {
  if (process.env.SKIPPER_REGISTRATION_OUTREACH_QUEUE_ENABLED !== "true" ||
      process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED !== "true" ||
      !Number.isSafeInteger(memberId) || memberId <= 0) return false;
  const db = await getDb();
  const [result] = await db.execute(sql`
    UPDATE skipper_registration_outreach_queue q
    INNER JOIN marketplace_users m ON m.id = q.memberId
    SET q.status = 'processing'
    WHERE q.memberId = ${memberId}
      AND q.status = 'queued'
      AND q.dueAt <= UTC_TIMESTAMP()
  `);
  return (result as unknown as { affectedRows: number }).affectedRows === 1;
}

/** Uncertain outcomes require human reconciliation, never automatic retry. */
export async function markSkipperRegistrationOutreachForReview(memberId: number): Promise<void> {
  if (!Number.isSafeInteger(memberId) || memberId <= 0) throw new Error("Invalid member ID");
  const db = await getDb();
  await db.execute(sql`
    UPDATE skipper_registration_outreach_queue
    SET status = 'review'
    WHERE memberId = ${memberId} AND status = 'processing'
  `);
}
