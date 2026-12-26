import "server-only";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { withSkipperCommercialDb } from "./skipper-commercial-db";
import { isSkipperAuthorityGeneration } from "./skipper-authority-generation";
import { getActiveSkipperStandingAuthorization, revalidateSkipperStandingAuthorization } from "./skipper-autonomous-correspondence-authorization";
import { SKIPPER_REGISTRATION_TEMPLATE } from "./skipper-registration-outreach-template";
import type { RegistrationOutreachCandidate } from "./skipper-registration-outreach-candidates";

export function autonomousRegistrationEnabled() {
  return process.env.SKIPPER_REGISTRATION_WORKER_ENABLED === "true" &&
    process.env.SKIPPER_REGISTRATION_OUTREACH_QUEUE_ENABLED === "true" &&
    process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED === "true" &&
    process.env.SKIPPER_AUTONOMOUS_CORRESPONDENCE_ENABLED === "true" &&
    process.env.SKIPPER_EMAIL_VERIFICATION_ENABLED === "true" &&
    process.env.SKIPPER_OUTREACH_SEND_ENABLED === "true";
}

export async function listAutonomousRegistrationCandidates(signal?: AbortSignal): Promise<RegistrationOutreachCandidate[]> {
  if (!autonomousRegistrationEnabled()) return [];
  const [rows] = await withSkipperCommercialDb(db => db.execute(sql`
    SELECT q.memberId, m.email
    FROM skipper_registration_outreach_queue q
    JOIN marketplace_users m ON m.id = q.memberId
    JOIN skipper_autonomous_correspondence_enrollments e ON e.memberId = q.memberId
    JOIN skipper_autonomous_correspondence_authorizations a ON a.workflow = 'registration_outreach'
      AND a.authorityKind = 'legacy'
    WHERE q.status = 'queued' AND q.claimId IS NULL AND q.reservationId IS NULL
      AND q.campaignRequestId IS NULL
      AND q.authorityGeneration IS NULL AND q.dueAt <= UTC_TIMESTAMP()
      AND q.createdAt >= e.enrolledAt AND e.enrolledAt >= a.authorizedAt
      AND e.revokedAt IS NULL AND a.revokedAt IS NULL AND a.suspendedAt IS NULL
      AND a.expiresAt > UTC_TIMESTAMP()
    ORDER BY q.dueAt, q.memberId LIMIT 10
  `), signal);
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row: {memberId?: unknown; email?: unknown}) => {
    const memberId = Number(row.memberId);
    const recipientEmail = row.email;
    if (!Number.isSafeInteger(memberId) || memberId <= 0 || typeof recipientEmail !== "string" ||
        recipientEmail.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,63}$/.test(recipientEmail)) return [];
    return [{memberId, recipientEmail, ...SKIPPER_REGISTRATION_TEMPLATE}];
  });
}

export async function claimAutonomousRegistration(candidate: RegistrationOutreachCandidate, signal?: AbortSignal) {
  if (!autonomousRegistrationEnabled()) return null;
  const grant = await getActiveSkipperStandingAuthorization("registration_outreach", candidate.memberId, candidate.recipientEmail, signal);
  if (!grant || grant.enrolledAfter < grant.authorizedAfter) return null;
  signal?.throwIfAborted();
  const claimId = randomUUID();
  const [result] = await withSkipperCommercialDb(db => db.execute(sql`
    UPDATE skipper_registration_outreach_queue q
    JOIN marketplace_users m ON m.id = q.memberId
    JOIN skipper_autonomous_correspondence_enrollments e ON e.memberId = q.memberId
    JOIN skipper_autonomous_correspondence_authorizations a ON a.workflow = 'registration_outreach'
      AND a.authorityKind = 'legacy'
    SET q.status = 'processing', q.claimId = ${claimId}, q.claimedAt = UTC_TIMESTAMP(),
        q.authorityGeneration = ${grant.authorityGeneration}
    WHERE q.memberId = ${candidate.memberId} AND BINARY m.email = ${candidate.recipientEmail}
      AND q.status = 'queued' AND q.claimId IS NULL AND q.reservationId IS NULL
      AND q.campaignRequestId IS NULL
      AND q.authorityGeneration IS NULL AND q.dueAt <= UTC_TIMESTAMP()
      AND q.createdAt >= e.enrolledAt AND e.enrolledAt >= a.authorizedAt
      AND e.revokedAt IS NULL AND a.revokedAt IS NULL AND a.suspendedAt IS NULL
      AND a.expiresAt > UTC_TIMESTAMP() AND a.authorityGeneration = ${grant.authorityGeneration}
      AND a.authorizedBy = ${grant.authorizedBy}
  `), signal);
  return (result as unknown as {affectedRows?: number}).affectedRows === 1
    ? {claimId, authorizedBy: grant.authorizedBy} : null;
}

// The generation comes only from the claimed database row, never the request.
export async function revalidateAutonomousRegistrationClaim(memberId: number, claimId: string, recipientEmail: string, signal?: AbortSignal) {
  if (!autonomousRegistrationEnabled()) return null;
  const [rows] = await withSkipperCommercialDb(db => db.execute(sql`
    SELECT q.authorityGeneration
    FROM skipper_registration_outreach_queue q
    JOIN marketplace_users m ON m.id = q.memberId
    JOIN skipper_autonomous_correspondence_enrollments e ON e.memberId = q.memberId
    WHERE q.memberId = ${memberId} AND q.claimId = ${claimId}
      AND q.status = 'processing' AND q.claimedAt IS NOT NULL
      AND q.campaignRequestId IS NULL
      AND q.createdAt >= e.enrolledAt AND q.dueAt <= UTC_TIMESTAMP()
      AND BINARY m.email = ${recipientEmail}
    LIMIT 2
  `), signal);
  if (!Array.isArray(rows) || rows.length !== 1 || !isSkipperAuthorityGeneration(rows[0].authorityGeneration)) return null;
  const grant = await revalidateSkipperStandingAuthorization("registration_outreach", memberId, recipientEmail, rows[0].authorityGeneration, signal);
  return grant && grant.enrolledAfter >= grant.authorizedAfter ? grant : null;
}
