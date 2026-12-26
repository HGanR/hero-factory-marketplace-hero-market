import "server-only";

import {
  skipperLegacyIncomingReplyOriginSql,
} from "./skipper-legacy-incoming-reply-origin";

import { sql } from "drizzle-orm";
import { withSkipperCommercialDb } from "./skipper-commercial-db";
import { getSkipperGoogleConfig } from "./skipper-google-config";

import {
  enqueueEligibleSkipperIncomingReplies,
  claimSkipperIncomingReply,
  markSkipperIncomingReplyForReview,
} from "./skipper-incoming-reply-queue";

import {
  deliverClaimedSkipperIncomingReply,
} from "./skipper-incoming-reply-delivery";

function workerEnabled(): boolean {
  return [
    process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED,
    process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED,
    process.env.SKIPPER_OUTREACH_SEND_ENABLED,
    process.env.SKIPPER_LIVE_REPLY_DRAFT_ENABLED,
    process.env.SKIPPER_AUTOMATIC_REPLY_SEND_ENABLED,
    process.env.SKIPPER_AUTOMATIC_REPLY_WORKER_ENABLED,
  ].every(value => value === "true");
}

export async function runSkipperIncomingReplyWorker(
  parentSignal?: AbortSignal
) {
  parentSignal?.throwIfAborted();
  const result = {
    mode: "disabled" as "disabled" | "automatic_pilot",
    discovered: 0,
    claimed: 0,
    sent: 0,
    review: 0,
    skipped: 0,
    errors: 0,
  };

  if (!workerEnabled()) return result;

  result.mode = "automatic_pilot";

  parentSignal?.throwIfAborted();

  await enqueueEligibleSkipperIncomingReplies();

  parentSignal?.throwIfAborted();

  const config = getSkipperGoogleConfig();
  const adminUsername =
    (process.env.ADMIN_USERNAME ?? "").trim();

  if (!adminUsername) {
    throw new Error("Executive authorization unavailable.");
  }

  const [rows] = await withSkipperCommercialDb(
    db => db.execute(sql`
    SELECT q.incomingId
    FROM skipper_incoming_reply_queue q
    INNER JOIN skipper_incoming_correspondence i
      ON i.id = q.incomingId
      AND i.agentId = q.agentId
      AND i.memberId = q.memberId
      AND i.gmailMessageId = q.gmailMessageId
      AND i.gmailThreadId = q.gmailThreadId
    INNER JOIN email_notifications e
      ON e.id = i.outboundNotificationId
    INNER JOIN marketplace_users m
      ON m.id = i.memberId
    INNER JOIN skipper_automatic_correspondence_authorizations a
      ON a.workflow = 'incoming_reply'
      AND BINARY a.pilotRecipient = BINARY i.senderEmail
    INNER JOIN marketplace_users admin
      ON admin.id = a.authorizedBy
    INNER JOIN skipper_correspondence_preferences p
      ON p.memberId = i.memberId
    WHERE q.status = 'queued'
      AND i.agentId = ${config.agentId}
      AND i.classification = 'THREAD_ADDRESS_MATCH'
      AND i.reviewStatus = 'PENDING'
      AND i.outboundNotificationId IS NOT NULL
      AND ${skipperLegacyIncomingReplyOriginSql()}
      AND BINARY LOWER(TRIM(m.email)) = BINARY i.senderEmail
      AND BINARY p.recipientEmail = BINARY i.senderEmail
      AND BINARY admin.username = ${adminUsername}
      AND admin.isActive = 1
      AND admin.isApproved = 1
      AND a.revokedAt IS NULL
      AND a.authorizedAt <= UTC_TIMESTAMP()
      AND a.expiresAt > UTC_TIMESTAMP()
      AND i.receivedAt >= a.authorizedAt
      AND p.consentRecordedAt IS NOT NULL
      AND p.consentRecordedAt <= UTC_TIMESTAMP()
      AND p.suppressedAt IS NULL
      AND NOT EXISTS (
        SELECT 1
        FROM skipper_incoming_reply_queue active
        WHERE active.memberId = q.memberId
          AND active.status IN ('processing', 'review')
      )
    ORDER BY i.receivedAt DESC, q.incomingId
    LIMIT 1
  `), parentSignal);

  if (!Array.isArray(rows)) {
    throw new Error("Reply queue unavailable.");
  }

  result.discovered = rows.length;

  for (const row of rows) {
    parentSignal?.throwIfAborted();

    if (!workerEnabled()) break;

    const incomingId = (
      row as { incomingId?: unknown }
    ).incomingId;

    if (
      typeof incomingId !== "string" ||
      !/^[a-f0-9]{64}$/.test(incomingId)
    ) {
      result.skipped++;
      continue;
    }

    parentSignal?.throwIfAborted();

    const claimId = await claimSkipperIncomingReply(
      incomingId
    );

    if (!claimId) {
      result.skipped++;
      continue;
    }

    result.claimed++;

    try {
      parentSignal?.throwIfAborted();

      const delivery =
        await deliverClaimedSkipperIncomingReply(
          incomingId,
          claimId,
          parentSignal
        );

      if (delivery.status === "sent") {
        result.sent++;

      } else if (delivery.status === "review") {
        result.review++;

      } else {
        await markSkipperIncomingReplyForReview(
          incomingId,
          claimId
        );

        result.review++;
      }

    } catch {
      result.errors++;

      try {
        await markSkipperIncomingReplyForReview(
          incomingId,
          claimId
        );

        result.review++;

      } catch {
        // Preserve uncertain processing records.
        // Never automatically reclaim or retransmit.
      }
    }
  }

  return result;
}
