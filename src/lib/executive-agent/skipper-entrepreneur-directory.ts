import "server-only";
import { sql } from "drizzle-orm";
import { withSkipperCommercialDb } from "./skipper-commercial-db";
import { entrepreneurProgressEnabled } from "./skipper-entrepreneur-progress-store";
import { SKIPPER_EMAIL_CONSENT_VERSION } from "@/lib/marketplace/skipper-email-verification-store";
import { RoadmapProgressError } from "./skipper-entrepreneur-progress";

export async function readEntrepreneurDirectory(adminId: number, memberId: number | null, signal: AbortSignal) {
  const adminName = process.env.ADMIN_USERNAME?.trim();
  if (!entrepreneurProgressEnabled()) throw new RoadmapProgressError("DISABLED");
  if (!adminName || !Number.isSafeInteger(adminId) || adminId <= 0 || (memberId !== null && (!Number.isSafeInteger(memberId) || memberId <= 0))) throw new RoadmapProgressError("UNAUTHORIZED");
  return withSkipperCommercialDb(async db => {
    const [database] = await db.execute(sql`SELECT DATABASE() AS dbName`);
    if (!Array.isArray(database) || database.length !== 1 || (database[0] as {dbName?: unknown}).dbName !== "skipper_validation") throw new RoadmapProgressError("ISOLATION_REQUIRED");
    const [admin] = await db.execute(sql`SELECT id FROM marketplace_users WHERE id = ${adminId}
      AND BINARY username = ${adminName} AND isActive = 1 AND isApproved = 1 LIMIT 1`);
    if (!Array.isArray(admin) || admin.length !== 1) throw new RoadmapProgressError("UNAUTHORIZED");
    const eligibility = sql`
      JOIN skipper_autonomous_correspondence_enrollments e ON e.memberId = m.id
      JOIN skipper_correspondence_preferences p ON p.memberId = m.id
      JOIN skipper_email_verifications v ON v.memberId = m.id`;
    const conditions = sql`e.revokedAt IS NULL AND e.enrolledAt <= UTC_TIMESTAMP()
      AND p.suppressedAt IS NULL AND p.consentRecordedAt IS NOT NULL
      AND p.consentRecordedAt = e.consentRecordedAt AND p.consentRecordedAt <= v.createdAt
      AND v.revokedAt IS NULL AND v.consumedAt IS NOT NULL AND v.createdAt <= v.consumedAt
      AND v.consumedAt < v.expiresAt AND v.consumedAt <= e.enrolledAt
      AND e.consentVersion = ${SKIPPER_EMAIL_CONSENT_VERSION} AND v.consentVersion = e.consentVersion
      AND BINARY LOWER(TRIM(m.email)) = BINARY e.recipientEmail
      AND BINARY p.recipientEmail = BINARY e.recipientEmail
      AND BINARY v.recipientEmail = BINARY e.recipientEmail`;
    if (memberId === null) {
      const [rows] = await db.execute(sql`
        SELECT m.id AS memberId, m.username, CASE WHEN r.memberId IS NULL THEN 0 ELSE 1 END AS hasProgress
        FROM marketplace_users m ${eligibility}
        LEFT JOIN skipper_entrepreneur_progress r ON r.memberId = m.id
        WHERE ${conditions} ORDER BY e.enrolledAt DESC, m.id DESC LIMIT 30`);
      if (!Array.isArray(rows)) throw new RoadmapProgressError("DIRECTORY_UNAVAILABLE");
      return { draftOnly: true, members: (rows as unknown as {memberId: unknown; username: unknown; hasProgress: unknown}[]).map(row => ({
        memberId: Number(row.memberId), username: typeof row.username === "string" ? row.username.slice(0,120) : "", hasProgress: Number(row.hasProgress) === 1,
      })).filter(row => Number.isSafeInteger(row.memberId) && row.memberId > 0 && row.memberId <= 2147483647) };
    }
    const agentId = process.env.SKIPPER_OUTREACH_AGENT_ID?.trim();
    if (!agentId) throw new RoadmapProgressError("EVIDENCE_UNAVAILABLE");
    const [rows] = await db.execute(sql`
      SELECT i.id AS incomingId, UNIX_TIMESTAMP(i.receivedAt) AS receivedAt
      FROM marketplace_users m ${eligibility}
      JOIN skipper_incoming_correspondence i ON i.memberId = m.id
      JOIN email_notifications n ON n.id = i.outboundNotificationId AND n.userId = m.id
      WHERE m.id = ${memberId} AND ${conditions}
        AND i.agentId = ${agentId} AND i.classification = 'THREAD_ADDRESS_MATCH'
        AND i.receivedAt >= e.enrolledAt AND i.receivedAt <= UTC_TIMESTAMP()
        AND BINARY i.senderEmail = BINARY e.recipientEmail
        AND BINARY LOWER(TRIM(n.recipientEmail)) = BINARY e.recipientEmail
        AND n.emailType = 'SKIPPER_OUTREACH' AND n.status = 'SENT'
        AND CASE WHEN JSON_VALID(n.metadata) THEN JSON_UNQUOTE(JSON_EXTRACT(n.metadata, '$.gmailThreadId')) ELSE NULL END = i.gmailThreadId
      ORDER BY i.receivedAt DESC, i.id DESC LIMIT 30`);
    if (!Array.isArray(rows)) throw new RoadmapProgressError("DIRECTORY_UNAVAILABLE");
    return { draftOnly: true, memberId, replies: (rows as unknown as {incomingId: unknown; receivedAt: unknown}[]).map(row => ({
      incomingId: typeof row.incomingId === "string" ? row.incomingId : "", receivedAt: Number(row.receivedAt),
    })).filter(row => /^[a-f0-9]{64}$/.test(row.incomingId) && Number.isSafeInteger(row.receivedAt) && row.receivedAt > 0) };
  }, signal);
}
