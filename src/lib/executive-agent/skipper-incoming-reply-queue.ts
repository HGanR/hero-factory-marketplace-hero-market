import "server-only";
import { sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { withSkipperCommercialDb } from "./skipper-commercial-db";
import { getSkipperGoogleConfig } from "./skipper-google-config";
import {
  getActiveSkipperPilotAuthorization,
} from "./skipper-automatic-correspondence-authorization";

type IncomingCandidate = {
  id: string;
  memberId: number;
  senderEmail: string;
};

export async function enqueueEligibleSkipperIncomingReplies() {
  if (
    process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED !== "true" ||
    process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED !== "true"
  ) return { queued: 0 };

  const config = getSkipperGoogleConfig();

  const [rows] = await withSkipperCommercialDb(db => db.execute(sql`
    SELECT i.id, i.memberId, i.senderEmail
    FROM skipper_incoming_correspondence i
    INNER JOIN skipper_automatic_correspondence_authorizations a
      ON a.workflow = 'incoming_reply'
      AND BINARY a.pilotRecipient = BINARY i.senderEmail
    LEFT JOIN skipper_incoming_reply_queue q
      ON q.incomingId = i.id
    WHERE i.agentId = ${config.agentId}
      AND i.classification = 'THREAD_ADDRESS_MATCH'
      AND i.reviewStatus = 'PENDING'
      AND i.memberId IS NOT NULL
      AND i.outboundNotificationId IS NOT NULL
      AND i.receivedAt >= a.authorizedAt
      AND a.revokedAt IS NULL
      AND a.expiresAt > UTC_TIMESTAMP()
      AND q.incomingId IS NULL
    ORDER BY i.receivedAt ASC
    LIMIT 10
  `));

  if (!Array.isArray(rows)) return { queued: 0 };

  let queued = 0;

  for (const row of rows as unknown as IncomingCandidate[]) {
    const memberId = Number(row.memberId);

    if (!/^[a-f0-9]{64}$/.test(row.id)) continue;

    const grant = await getActiveSkipperPilotAuthorization(
      "incoming_reply", memberId, row.senderEmail
    );

    if (!grant) continue;

    const [result] = await withSkipperCommercialDb(db => db.execute(sql`
      INSERT INTO skipper_incoming_reply_queue (
        incomingId, agentId, memberId,
        gmailMessageId, gmailThreadId, status
      )
      SELECT id, agentId, memberId,
        gmailMessageId, gmailThreadId, 'queued'
      FROM skipper_incoming_correspondence
      WHERE id = ${row.id}
        AND agentId = ${config.agentId}
        AND memberId = ${memberId}
        AND BINARY senderEmail = ${row.senderEmail}
        AND classification = 'THREAD_ADDRESS_MATCH'
        AND reviewStatus = 'PENDING'
      ON DUPLICATE KEY UPDATE incomingId = incomingId
    `));

    const outcome = result as unknown as {
      affectedRows?: number;
    };

    if (outcome.affectedRows === 1) queued++;
  }

  return { queued };
}

export async function claimSkipperIncomingReply(
  incomingId: string
): Promise<string | null> {
  if (
    process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED !== "true" ||
    process.env.SKIPPER_OUTREACH_SEND_ENABLED !== "true" ||
    !/^[a-f0-9]{64}$/.test(incomingId)
  ) return null;

  const claimId = randomUUID();

  return withSkipperCommercialDb(db => db.transaction(async tx => {
    const [targets] = await tx.execute(sql`
      SELECT memberId, agentId, gmailThreadId
      FROM skipper_incoming_reply_queue
      WHERE incomingId = ${incomingId}
        AND status = 'queued'
      LIMIT 1
    `);

    if (!Array.isArray(targets) || targets.length !== 1) {
      return null;
    }

    const target = targets[0] as {
      memberId: number;
      agentId: string;
      gmailThreadId: string;
    };

    // Serialize automatic reply claims for the same member.
    const [members] = await tx.execute(sql`
      SELECT id
      FROM marketplace_users
      WHERE id = ${target.memberId}
      FOR UPDATE
    `);

    if (!Array.isArray(members) || members.length !== 1) {
      return null;
    }

    // Use a locking read to inspect current queue state.
    const [active] = await tx.execute(sql`
      SELECT incomingId
      FROM skipper_incoming_reply_queue
      WHERE memberId = ${target.memberId}
        AND status IN ('processing', 'review')
      LIMIT 1
      FOR UPDATE
    `);

    if (!Array.isArray(active) || active.length !== 0) {
      return null;
    }

    const [result] = await tx.execute(sql`
      UPDATE skipper_incoming_reply_queue
      SET status = 'processing',
          claimId = ${claimId},
          claimedAt = UTC_TIMESTAMP()
      WHERE incomingId = ${incomingId}
        AND memberId = ${target.memberId}
        AND agentId = ${target.agentId}
        AND gmailThreadId = ${target.gmailThreadId}
        AND status = 'queued'
    `);

    const outcome = result as unknown as {
      affectedRows?: number;
    };

    return outcome.affectedRows === 1 ? claimId : null;
  }));
}


/** Retrieve encrypted correspondence for a currently owned claim.
 * Never expose this function through a public endpoint.
 */
export async function loadClaimedSkipperIncomingReply(
  incomingId: string,
  claimId: string
) {
  if (
    process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED !== "true" ||
    !/^[a-f0-9]{64}$/.test(incomingId) ||
    !/^[a-f0-9-]{36}$/.test(claimId)
  ) return null;

  const config = getSkipperGoogleConfig();

  const [rows] = await withSkipperCommercialDb(db => db.execute(sql`
    SELECT
      i.id,
      i.memberId,
      i.senderEmail,
      i.gmailMessageId,
      i.gmailThreadId,
      i.bodyEncrypted,
      i.outboundNotificationId
    FROM skipper_incoming_reply_queue q
    INNER JOIN skipper_incoming_correspondence i
      ON i.id = q.incomingId
      AND i.agentId = q.agentId
      AND i.memberId = q.memberId
      AND i.gmailMessageId = q.gmailMessageId
      AND i.gmailThreadId = q.gmailThreadId
    INNER JOIN email_notifications e
      ON e.id = i.outboundNotificationId
      AND e.userId = i.memberId
      AND BINARY LOWER(TRIM(e.recipientEmail)) = BINARY i.senderEmail
    INNER JOIN skipper_automatic_correspondence_authorizations a
      ON a.workflow = 'incoming_reply'
      AND BINARY a.pilotRecipient = BINARY i.senderEmail
    WHERE q.incomingId = ${incomingId}
      AND q.claimId = ${claimId}
      AND q.status = 'processing'
      AND i.agentId = ${config.agentId}
      AND i.classification = 'THREAD_ADDRESS_MATCH'
      AND i.reviewStatus = 'PENDING'
      AND i.receivedAt >= a.authorizedAt
      AND a.revokedAt IS NULL
      AND a.expiresAt > UTC_TIMESTAMP()
      AND e.emailType = 'SKIPPER_OUTREACH'
      AND e.status = 'SENT'
      AND CASE
        WHEN JSON_VALID(e.metadata)
        THEN JSON_UNQUOTE(
          JSON_EXTRACT(e.metadata, '$.gmailThreadId')
        )
        ELSE NULL
      END = i.gmailThreadId
    LIMIT 1
  `));

  if (!Array.isArray(rows) || rows.length !== 1) {
    return null;
  }

  const row = rows[0] as unknown as {
    id: string;
    memberId: number;
    senderEmail: string;
    gmailMessageId: string;
    gmailThreadId: string;
    bodyEncrypted: string;
    outboundNotificationId: string;
  };

  const memberId = Number(row.memberId);

  const grant = await getActiveSkipperPilotAuthorization(
    "incoming_reply", memberId, row.senderEmail
  );

  if (!grant) return null;

  return {
    ...row,
    memberId,
    authorizedBy: grant.authorizedBy,
  };
}

/** Uncertain or rejected processing must not be retried automatically. */
export async function markSkipperIncomingReplyForReview(
  incomingId: string,
  claimId: string
): Promise<boolean> {

  const [result] = await withSkipperCommercialDb(db => db.execute(sql`
    UPDATE skipper_incoming_reply_queue
    SET status = 'review',
        completedAt = UTC_TIMESTAMP()
    WHERE incomingId = ${incomingId}
      AND claimId = ${claimId}
      AND status = 'processing'
  `));

  const outcome = result as unknown as {
    affectedRows?: number;
  };

  return outcome.affectedRows === 1;
}
