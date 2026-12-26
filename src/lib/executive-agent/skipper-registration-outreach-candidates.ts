import "server-only";
import { SKIPPER_REGISTRATION_TEMPLATE } from "./skipper-registration-outreach-template";
import { sql } from "drizzle-orm";
import { withSkipperCommercialDb } from "./skipper-commercial-db";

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
export async function listDueSkipperRegistrationOutreach(pilotOnly = false): Promise<RegistrationOutreachCandidate[]> {
  if (process.env.SKIPPER_REGISTRATION_OUTREACH_QUEUE_ENABLED !== "true") return [];
  const adminUsername =
    (process.env.ADMIN_USERNAME ?? "").trim();

  if (pilotOnly && !adminUsername) return [];

  const pilotFilter = pilotOnly ? sql`
    AND EXISTS (
      SELECT 1
      FROM skipper_automatic_correspondence_authorizations a
      INNER JOIN marketplace_users admin
        ON admin.id = a.authorizedBy
      INNER JOIN skipper_correspondence_preferences p
        ON p.memberId = m.id
      WHERE a.workflow = 'registration_outreach'
        AND BINARY a.pilotRecipient = BINARY LOWER(TRIM(m.email))
        AND BINARY p.recipientEmail = BINARY a.pilotRecipient
        AND BINARY admin.username = ${adminUsername}
        AND admin.isActive = 1
        AND admin.isApproved = 1
        AND a.revokedAt IS NULL
        AND a.authorizedAt <= UTC_TIMESTAMP()
        AND a.expiresAt > UTC_TIMESTAMP()
        AND p.consentRecordedAt IS NOT NULL
        AND p.consentRecordedAt <= UTC_TIMESTAMP()
        AND p.suppressedAt IS NULL
    )
  ` : sql``;

  const [rows] = await withSkipperCommercialDb(
    db => db.execute(sql`
    SELECT q.memberId, m.email
    FROM skipper_registration_outreach_queue q
    INNER JOIN marketplace_users m ON m.id = q.memberId
    WHERE q.status = 'queued' AND q.dueAt <= UTC_TIMESTAMP()
      AND q.campaignRequestId IS NULL
      AND q.authorityGeneration IS NULL
      AND q.claimId IS NULL
      AND q.reservationId IS NULL
    ${pilotFilter}
    ORDER BY q.dueAt, q.memberId
    LIMIT 10
  `));
  return (rows as unknown as { memberId: number | string; email: string }[]).flatMap(row => {
    const memberId = Number(row.memberId);
    const recipientEmail = typeof row.email === "string" ? row.email.trim().toLowerCase() : "";
    if (!Number.isSafeInteger(memberId) || memberId <= 0 || recipientEmail.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(recipientEmail)) return [];
    return [{
      memberId,
      recipientEmail,
      ...SKIPPER_REGISTRATION_TEMPLATE,
    }];
  });
}
