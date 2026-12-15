import "server-only";
import { sql } from "drizzle-orm";
import { withSkipperCommercialDb } from "./skipper-commercial-db";

export type AutomaticCorrespondenceWorkflow = "registration_outreach" | "incoming_reply";

/** Read-only gate. Must be rechecked immediately before authorized delivery.
 * Missing rows, expired grants and storage failures never authorize a send.
 */
export async function getActiveSkipperPilotAuthorization(
  workflow: AutomaticCorrespondenceWorkflow,
  memberId: number,
  recipientEmail: string,
): Promise<{ authorizedBy: number } | null> {
  if (process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED !== "true") return null;
  if (workflow !== "registration_outreach" && workflow !== "incoming_reply") return null;
  if (!Number.isSafeInteger(memberId) || memberId <= 0) return null;
  const adminUsername = (process.env.ADMIN_USERNAME ?? "").trim();
  if (!adminUsername) return null;
  const email = recipientEmail.trim().toLowerCase();
  if (!email || email.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) return null;
  try {
    const [rows] = await withSkipperCommercialDb(
      db => db.execute(sql`
      SELECT a.authorizedBy
      FROM skipper_automatic_correspondence_authorizations a
      INNER JOIN marketplace_users admin ON admin.id = a.authorizedBy
      INNER JOIN marketplace_users member ON member.id = ${memberId}
      INNER JOIN skipper_correspondence_preferences p ON p.memberId = member.id
      WHERE a.workflow = ${workflow}
        AND BINARY a.pilotRecipient = ${email}
        AND BINARY LOWER(TRIM(member.email)) = ${email}
        AND BINARY p.recipientEmail = ${email}
        AND BINARY admin.username = ${adminUsername}
        AND admin.isActive = 1 AND admin.isApproved = 1
        AND a.revokedAt IS NULL
        AND a.authorizedAt <= UTC_TIMESTAMP()
        AND a.expiresAt > UTC_TIMESTAMP()
        AND p.consentRecordedAt IS NOT NULL
        AND p.consentRecordedAt <= UTC_TIMESTAMP()
        AND p.suppressedAt IS NULL
      LIMIT 1
    `));
    if (!Array.isArray(rows) || rows.length !== 1) return null;
    const row = rows[0] as { authorizedBy?: unknown };
    const authorizedBy = Number(row.authorizedBy);
    if (!Number.isSafeInteger(authorizedBy) || authorizedBy <= 0) {
      return null;
    }
    return { authorizedBy };
  } catch {
    return null;
  }
}

/** Compatibility gate for existing correspondence callers. */
export async function hasActiveSkipperPilotAuthorization(
  workflow: AutomaticCorrespondenceWorkflow,
  memberId: number,
  recipientEmail: string,
): Promise<boolean> {
  return (await getActiveSkipperPilotAuthorization(
    workflow, memberId, recipientEmail
  )) !== null;
}
