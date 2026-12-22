import "server-only";
import { sql } from "drizzle-orm";
import { withSkipperCommercialDb } from "./skipper-commercial-db";
import { encryptSkipperCorrespondence, decryptSkipperCorrespondence } from "./skipper-correspondence-encryption";
import { SKIPPER_EMAIL_CONSENT_VERSION } from "@/lib/marketplace/skipper-email-verification-store";
import { applyProgressCommand, draftForProgress, validateProgress, RoadmapProgressError, type ProgressCommand, type VerifiedEvidence } from "./skipper-entrepreneur-progress";

export type ProgressRequest = { memberId: number } & (({ revision: number } & (ProgressCommand | { action: "delete" })) | { action: "preview"; revision?: number });
const reject = (code: string): never => { throw new RoadmapProgressError(code); };
const recordId = (memberId: number, revision: number) => "entrepreneur-progress:" + memberId + ":" + revision;
export function entrepreneurProgressEnabled() {
  return process.env.VERCEL_ENV === "preview" && process.env.SKIPPER_ENTREPRENEUR_ROADMAP_PROGRESS_ENABLED === "true";
}
function reviewedProfile(p: ReturnType<typeof validateProgress>) {
  if (p.participation !== "confirmed") return null;
  return { focus: p.focus, reviewedAnswers: Object.entries(p.answers).map(([stage, answer]) => ({stage, summary: answer.summary})) };
}
const number = (value: unknown) => typeof value === "number" || (typeof value === "string" && /^[0-9]+$/.test(value)) ? Number(value) : NaN;

export async function reviewMemberEntrepreneurProgress(adminId: number, request: ProgressRequest, signal: AbortSignal) {
  if (!entrepreneurProgressEnabled()) reject("DISABLED");
  const { memberId } = request;
  const requestedRevision = request.revision;
  if (!Number.isSafeInteger(memberId) || memberId <= 0 || (requestedRevision !== undefined && (!Number.isSafeInteger(requestedRevision) || requestedRevision < 0)) ||
      (request.action !== "preview" && requestedRevision === undefined) ||
      !Number.isSafeInteger(adminId) || adminId <= 0 || !process.env.ADMIN_USERNAME?.trim()) reject("INVALID_PROGRESS");
  return withSkipperCommercialDb(async db => {
    // Mandatory server-side environment boundary, even if a preview is mislinked.
    const [database] = await db.execute(sql`SELECT DATABASE() AS dbName`);
    if (!Array.isArray(database) || database.length !== 1 || (database[0] as {dbName?: unknown}).dbName !== "skipper_validation") reject("ISOLATION_REQUIRED");

    return db.transaction(async tx => {
      const [admin] = await tx.execute(sql`SELECT id FROM marketplace_users WHERE id = ${adminId}
        AND BINARY username = ${process.env.ADMIN_USERNAME!.trim()} AND isActive = 1 AND isApproved = 1 LIMIT 1`);
      if (!Array.isArray(admin) || admin.length !== 1) reject("UNAUTHORIZED");
      const [member] = await tx.execute(sql`SELECT id FROM marketplace_users WHERE id = ${memberId} FOR UPDATE`);
      if (!Array.isArray(member) || member.length !== 1) reject("MEMBER_UNAVAILABLE");

      const [rows] = await tx.execute(sql`SELECT revision, encryptedProgress, expiresAt <= UTC_TIMESTAMP() AS expired
        FROM skipper_entrepreneur_progress WHERE memberId = ${memberId} FOR UPDATE`);
      if (!Array.isArray(rows) || rows.length > 1) reject("PROGRESS_UNAVAILABLE");
      const row = (rows as unknown as Array<{revision: unknown; encryptedProgress: string; expired: unknown}>)[0];
      const storedRevision = row ? number(row.revision) : 0;
      if (!Number.isSafeInteger(storedRevision) || (requestedRevision !== undefined && storedRevision !== requestedRevision)) reject("REVISION_CONFLICT");
      const revision = storedRevision;

      // Erasure is possible after suppression, revocation, expiration or an unavailable encryption key.
      if (request.action === "delete") {
        if (row) await tx.execute(sql`DELETE FROM skipper_entrepreneur_progress WHERE memberId = ${memberId} AND revision = ${revision}`);
        return { draftOnly: true, deleted: true };
      }
      if (row && number(row.expired) !== 0) {
        if (request.action === "preview") return { draftOnly: true, revision, roadmap: null, blockedReason: "PROGRESS_EXPIRED" };
        reject("PROGRESS_EXPIRED");
      }
      let current: ReturnType<typeof validateProgress> | null = null;
      if (row) {
        try { current = validateProgress(JSON.parse(decryptSkipperCorrespondence(row.encryptedProgress, recordId(memberId, revision)))); }
        catch {
          if (request.action === "preview") return { draftOnly: true, revision, roadmap: null, blockedReason: "PROGRESS_UNAVAILABLE" };
          reject("PROGRESS_UNAVAILABLE");
        }
      }

      // Pause and decline remain available even after correspondence consent has been revoked.
      if (request.action === "pause" || request.action === "decline") {
        if (!current) reject("NOT_ENROLLED");
      } else {
        // Revalidate the same consent/enrollment and verified identity for all previews and positive changes.
        const [eligible] = await tx.execute(sql`
          SELECT UNIX_TIMESTAMP(e.enrolledAt) AS enrollment
          FROM marketplace_users m
          JOIN skipper_autonomous_correspondence_enrollments e ON e.memberId = m.id
          JOIN skipper_correspondence_preferences p ON p.memberId = m.id
          JOIN skipper_email_verifications v ON v.memberId = m.id
          WHERE m.id = ${memberId} AND e.revokedAt IS NULL AND e.enrolledAt <= UTC_TIMESTAMP()
            AND p.suppressedAt IS NULL AND p.consentRecordedAt IS NOT NULL
            AND p.consentRecordedAt = e.consentRecordedAt AND p.consentRecordedAt <= v.createdAt
            AND v.revokedAt IS NULL AND v.consumedAt IS NOT NULL AND v.createdAt <= v.consumedAt
            AND v.consumedAt < v.expiresAt AND v.consumedAt <= e.enrolledAt
            AND e.consentVersion = ${SKIPPER_EMAIL_CONSENT_VERSION} AND v.consentVersion = e.consentVersion
            AND BINARY LOWER(TRIM(m.email)) = BINARY e.recipientEmail
            AND BINARY p.recipientEmail = BINARY e.recipientEmail
            AND BINARY v.recipientEmail = BINARY e.recipientEmail
          LIMIT 2 FOR UPDATE`);
        if (!Array.isArray(eligible) || eligible.length !== 1) {
          if (request.action === "preview") return { draftOnly: true, revision, roadmap: null, blockedReason: "CONSENT_UNAVAILABLE" };
          reject("CONSENT_UNAVAILABLE");
        }
        const enrollment = number((eligible as unknown as Array<{enrollment: unknown}>)[0].enrollment);
        if (!Number.isSafeInteger(enrollment) || enrollment <= 0 || (current && current.enrollment !== enrollment)) {
          if (request.action === "preview") return { draftOnly: true, revision, roadmap: null, blockedReason: "CONSENT_CHANGED" };
          reject("CONSENT_CHANGED");
        }

        if (request.action === "preview") {
          if (!current) return { draftOnly: true, revision: 0, roadmap: null };
          return { draftOnly: true, revision, roadmap: draftForProgress(current), profile: reviewedProfile(current) };
        }
        if (request.action !== "enroll" && request.action !== "answer") reject("INVALID_PROGRESS");
        const evidenceRequest = request as Extract<ProgressCommand, {action: "enroll" | "answer"}>;
        const priorStage = current ? Object.values(current.answers).at(-1) : undefined;
        const priorIncomingId = priorStage?.incomingId ?? current?.consentIncomingId ?? null;
        const agentId = process.env.SKIPPER_OUTREACH_AGENT_ID?.trim();
        if (!agentId) reject("EVIDENCE_UNAVAILABLE");
        const [incoming] = await tx.execute(sql`
          SELECT i.id AS incomingId, i.gmailThreadId AS threadId
          FROM skipper_incoming_correspondence i
          JOIN email_notifications n ON n.id = i.outboundNotificationId AND n.userId = i.memberId
          JOIN skipper_autonomous_correspondence_enrollments e ON e.memberId = i.memberId
          WHERE i.id = ${evidenceRequest.incomingId} AND i.memberId = ${memberId}
            AND i.agentId = ${agentId} AND i.classification = 'THREAD_ADDRESS_MATCH'
            AND i.receivedAt >= e.enrolledAt AND i.receivedAt <= UTC_TIMESTAMP()
            AND (${priorIncomingId} IS NULL OR EXISTS (SELECT 1 FROM skipper_incoming_correspondence previous
              WHERE previous.id = ${priorIncomingId} AND previous.memberId = i.memberId
                AND previous.agentId = i.agentId AND previous.gmailThreadId = i.gmailThreadId
                AND previous.receivedAt <= i.receivedAt))
            AND BINARY i.senderEmail = BINARY e.recipientEmail
            AND BINARY LOWER(TRIM(n.recipientEmail)) = BINARY e.recipientEmail
            AND n.emailType = 'SKIPPER_OUTREACH' AND n.status = 'SENT'
            AND CASE WHEN JSON_VALID(n.metadata) THEN JSON_UNQUOTE(JSON_EXTRACT(n.metadata, '$.gmailThreadId')) ELSE NULL END = i.gmailThreadId
          LIMIT 2 FOR UPDATE`);
        if (!Array.isArray(incoming) || incoming.length !== 1) reject("EVIDENCE_UNAVAILABLE");
        const evidence = { ...(incoming as unknown as Array<{incomingId: string; threadId: string}>)[0], enrollment } satisfies VerifiedEvidence;
        const next = applyProgressCommand(current, evidenceRequest, evidence);
        return save(next);
      }
      return save(applyProgressCommand(current, request as ProgressCommand));

      async function save(next: ReturnType<typeof validateProgress>) {
        signal.throwIfAborted();
        if (!entrepreneurProgressEnabled()) reject("DISABLED");
        if (revision >= 4294967294) reject("REVISION_LIMIT");
        const nextRevision = revision + 1;
        const encrypted = encryptSkipperCorrespondence(JSON.stringify(next), recordId(memberId, nextRevision));
        const [result] = row
          ? await tx.execute(sql`UPDATE skipper_entrepreneur_progress SET revision = ${nextRevision}, encryptedProgress = ${encrypted},
              reviewedBy = ${adminId}, updatedAt = UTC_TIMESTAMP() WHERE memberId = ${memberId} AND revision = ${revision}`)
          : await tx.execute(sql`INSERT INTO skipper_entrepreneur_progress
              (memberId, revision, encryptedProgress, reviewedBy, createdAt, updatedAt, expiresAt)
              VALUES (${memberId}, ${nextRevision}, ${encrypted}, ${adminId}, UTC_TIMESTAMP(), UTC_TIMESTAMP(), DATE_ADD(UTC_TIMESTAMP(), INTERVAL 90 DAY))`);
        if ((result as unknown as {affectedRows?: number}).affectedRows !== 1) reject("REVISION_CONFLICT");
        return { draftOnly: true, revision: nextRevision, roadmap: draftForProgress(next), profile: reviewedProfile(next) };
      }
    });
  }, signal);
}
