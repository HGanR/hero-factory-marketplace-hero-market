import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";

export type RegistrationOutreachCandidate = {
  memberId: number;
  recipientEmail: string;
  subject: string;
  bodyText: string;
  purpose: "initial_outreach";
};

/** Read-only discovery. Candidates are not reserved, approved or sent.
 * A delivery worker must recheck consent, suppression and member identity,
 * atomically claim the queue row and use the existing authorized executor.
 */
export async function listDueSkipperRegistrationOutreach(): Promise<RegistrationOutreachCandidate[]> {
  if (process.env.SKIPPER_REGISTRATION_OUTREACH_QUEUE_ENABLED !== "true") return [];
  const db = await getDb();
  const [rows] = await db.execute(sql`
    SELECT q.memberId, m.email
    FROM skipper_registration_outreach_queue q
    INNER JOIN marketplace_users m ON m.id = q.memberId
    WHERE q.status = 'queued' AND q.dueAt <= UTC_TIMESTAMP()
    ORDER BY q.dueAt, q.memberId
    LIMIT 10
  `);
  return (rows as unknown as { memberId: number | string; email: string }[]).flatMap(row => {
    const memberId = Number(row.memberId);
    const recipientEmail = typeof row.email === "string" ? row.email.trim().toLowerCase() : "";
    if (!Number.isSafeInteger(memberId) || memberId <= 0 || recipientEmail.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(recipientEmail)) return [];
    return [{
      memberId,
      recipientEmail,
      subject: "Welcome to TroothHurtz — meet SKIPPER",
      bodyText: "Hello,\n\nI'm SKIPPER, the Executive AI Agent for TroothHurtz. Thank you for registering. I'd like to understand your goals, ideas, and what you hope to accomplish so I can help you find a suitable starting point.\n\nWhat would you like to explore or build?\n\nIf you prefer not to receive further outreach, please reply and let us know.\n\nBest regards,\nSKIPPER",
      purpose: "initial_outreach" as const,
    }];
  });
}
