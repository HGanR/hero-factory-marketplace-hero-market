import "server-only";

import {
  skipperLegacyIncomingReplyOriginSql,
} from "./skipper-legacy-incoming-reply-origin";

import {
  canSendSkipperPromotionalAsset,
} from "./skipper-promotional-history";


import {
  loadSkipperPromotionalAttachment,
} from "./skipper-promotional-assets";


import { sql } from "drizzle-orm";
import {
  withSkipperCommercialDb,
} from "./skipper-commercial-db";
import * as schema from "@/lib/db/schema";

import {
  getValidSkipperGoogleAccessToken,
} from "@/lib/agent-plugins/google-token";

import {
  loadClaimedSkipperIncomingReply,
  markSkipperIncomingReplyForReview,
} from "./skipper-incoming-reply-queue";

import {
  draftClaimedSkipperIncomingReply,
} from "./skipper-incoming-reply-draft";

import {
  fetchVerifiedSkipperReplyMetadata,
  verifySkipperLatestThreadMessage,
} from "./skipper-reply-metadata";

import {
  buildSkipperThreadedReply,
} from "./skipper-threaded-reply-mime";

import {
  reserveSkipperSend,
} from "./skipper-send-reservation";

function deliveryEnabled() {
  return (
    process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED === "true" &&
    process.env.SKIPPER_OUTREACH_SEND_ENABLED === "true" &&
    process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED === "true" &&
    process.env.SKIPPER_LIVE_REPLY_DRAFT_ENABLED === "true" &&
    process.env.SKIPPER_AUTOMATIC_REPLY_SEND_ENABLED === "true"
  );
}

/** Deliver only a previously claimed, authorized incoming reply. */
export async function deliverClaimedSkipperIncomingReply(
  incomingId: string,
  claimId: string,
  parentSignal?: AbortSignal
) {
  const deadline = AbortSignal.timeout(120000);
  const signal = parentSignal
    ? AbortSignal.any([deadline, parentSignal])
    : deadline;

  if (!deliveryEnabled()) {
    return { status: "disabled" as const };
  }

  let reservationId: string | undefined;

  try {
    signal.throwIfAborted();
    const record = await loadClaimedSkipperIncomingReply(
      incomingId, claimId
    );

    if (!record) {
      throw new Error("Authorized correspondence unavailable.");
    }

    const metadata = await fetchVerifiedSkipperReplyMetadata({
      gmailMessageId: record.gmailMessageId,
      gmailThreadId: record.gmailThreadId,
      recipientEmail: record.senderEmail,
    }, signal);

    if (!metadata) {
      throw new Error("Reply metadata unavailable.");
    }

    if (!await verifySkipperLatestThreadMessage({
      gmailMessageId: record.gmailMessageId,
      gmailThreadId: record.gmailThreadId,
    }, signal)) {
      throw new Error("Reply target is no longer current.");
    }

    const draft = await draftClaimedSkipperIncomingReply(
      incomingId, claimId, signal
    );

    if (
      !draft ||
      draft.memberId !== record.memberId ||
      draft.recipientEmail !== record.senderEmail ||
      draft.authorizedBy !== record.authorizedBy ||
      draft.gmailMessageId !== record.gmailMessageId ||
      draft.gmailThreadId !== record.gmailThreadId
    ) {
      throw new Error("Reply authorization changed.");
    }

    const subject = /^re:\s*/i.test(metadata.subject)
      ? metadata.subject
      : "Re: " + metadata.subject;

    const candidateAttachment = draft.promotionalAssetId
      ? await loadSkipperPromotionalAttachment(
          draft.promotionalAssetId
        )
      : null;

    const attachment =
      candidateAttachment &&
      draft.promotionalAssetId &&
      await canSendSkipperPromotionalAsset(
        record.memberId,
        record.senderEmail,
        draft.promotionalAssetId,
        candidateAttachment.sha256
      )
        ? candidateAttachment
        : null;

    const mime = buildSkipperThreadedReply({
      recipientEmail: record.senderEmail,
      subject,
      bodyText: draft.bodyText,
      gmailThreadId: record.gmailThreadId,
      inReplyTo: metadata.inReplyTo,
      references: metadata.references,
      ...(attachment ? { attachment } : {}),

    });


    const token = await getValidSkipperGoogleAccessToken(
      AbortSignal.any([signal, AbortSignal.timeout(25000)])
    );

    if (!token) {
      throw new Error("Verified mailbox unavailable.");
    }

    const confirmed = await loadClaimedSkipperIncomingReply(
      incomingId, claimId
    );

    if (
      !deliveryEnabled() ||
      !confirmed ||
      confirmed.authorizedBy !== record.authorizedBy ||
      confirmed.memberId !== record.memberId ||
      confirmed.senderEmail !== record.senderEmail ||
      confirmed.gmailMessageId !== record.gmailMessageId ||
      confirmed.gmailThreadId !== record.gmailThreadId ||
      confirmed.bodyEncrypted !== record.bodyEncrypted
    ) {
      throw new Error("Final authorization rejected.");
    }

    signal.throwIfAborted();

    reservationId = await withSkipperCommercialDb(
      db => db.transaction(async tx => {
        const pendingId = await reserveSkipperSend(tx, {
          approvalId: "standing-" + claimId,
          memberId: record.memberId,
          recipientEmail: record.senderEmail,
          subject,
          bodyText: draft.bodyText,
          purpose: "follow_up",
          ...(attachment && draft.promotionalAssetId ? {
            promotionalAttachment: {
              assetId: draft.promotionalAssetId,
              filename: attachment.filename,
              sha256: attachment.sha256,
            },
          } : {}),
          automaticReply: {
            incomingId,
            authorizedBy: record.authorizedBy,
            gmailThreadId: record.gmailThreadId,
          },
        });

        const [linked] = await tx.execute(sql`
          UPDATE skipper_incoming_reply_queue q
          INNER JOIN skipper_incoming_correspondence i
            ON i.id = q.incomingId
            AND i.agentId = q.agentId
            AND i.memberId = q.memberId
            AND i.gmailMessageId = q.gmailMessageId
            AND i.gmailThreadId = q.gmailThreadId
          INNER JOIN email_notifications e
            ON e.id = i.outboundNotificationId
          SET q.reservationId = ${pendingId}
          WHERE q.incomingId = ${incomingId}
            AND q.claimId = ${claimId}
            AND q.status = 'processing'
            AND q.reservationId IS NULL
            AND i.classification = 'THREAD_ADDRESS_MATCH'
            AND i.reviewStatus = 'PENDING'
            AND ${skipperLegacyIncomingReplyOriginSql()}
        `);

        if (
          (linked as unknown as { affectedRows?: number })
            .affectedRows !== 1
        ) {
          throw new Error("Delivery reservation not linked.");
        }
        return pendingId;
      }),
      signal
    );

    if (!await verifySkipperLatestThreadMessage({
      gmailMessageId: record.gmailMessageId,
      gmailThreadId: record.gmailThreadId,
    }, signal)) {
      throw new Error("Conversation changed before transmission.");
    }

    const finalGrant = await loadClaimedSkipperIncomingReply(
      incomingId, claimId
    );

    if (
      !deliveryEnabled() ||
      !finalGrant ||
      finalGrant.authorizedBy !== record.authorizedBy ||
      finalGrant.memberId !== record.memberId ||
      finalGrant.senderEmail !== record.senderEmail ||
      finalGrant.gmailMessageId !== record.gmailMessageId ||
      finalGrant.gmailThreadId !== record.gmailThreadId ||
      finalGrant.bodyEncrypted !== record.bodyEncrypted
    ) {
      throw new Error("Transmission authorization withdrawn.");
    }

    signal.throwIfAborted();

    const response = await fetch(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(mime),
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.any([
          signal, AbortSignal.timeout(20000)
        ]),
      }
    );

    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error("Provider acceptance uncertain.");
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let responseSize = 0;

    try {
      while (true) {
        signal.throwIfAborted();
        const { done, value } = await reader.read();

        if (done) break;

        responseSize += value.byteLength;

        if (responseSize > 65536) {
          await reader.cancel();
          throw new Error("Provider response exceeded limit.");
        }

        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }

    const result = JSON.parse(
      Buffer.concat(chunks).toString("utf8")
    ) as {
      id?: string;
      threadId?: string;
    };

    if (
      !response.ok ||
      typeof result.id !== "string" ||
      !/^[a-zA-Z0-9_-]{1,191}$/.test(result.id) ||
      result.threadId !== record.gmailThreadId
    ) {
      throw new Error("Provider acceptance uncertain.");
    }

    await withSkipperCommercialDb(isolated => isolated.transaction(async tx => {
      const [notification] = await tx.update(schema.emailNotifications).set({
        status: "SENT",
        sentAt: new Date(),
        metadata: JSON.stringify({
          approvalId: "standing-" + claimId,
          authorizationMode: "standing_incoming_reply",
          authorizedBy: record.authorizedBy,
          incomingId,
          purpose: "follow_up",
          gmailMessageId: result.id,
          gmailThreadId: result.threadId,
          promotionalAssetId: attachment
            ? draft.promotionalAssetId
            : null,
          promotionalAttachmentFilename:
            attachment?.filename ?? null,
          promotionalAttachmentSha256:
            attachment?.sha256 ?? null,
          reconciliationRequired: false,
        }),
      }).where(sql`
        ${schema.emailNotifications.id} = ${reservationId}
        AND ${schema.emailNotifications.userId} = ${record.memberId}
        AND BINARY ${schema.emailNotifications.recipientEmail} =
          ${record.senderEmail}
        AND ${schema.emailNotifications.emailType} = 'SKIPPER_OUTREACH'
        AND ${schema.emailNotifications.status} = 'PENDING'
      `);

      if (
        (notification as unknown as { affectedRows?: number })
          .affectedRows !== 1
      ) {
        throw new Error("Notification finalization failed.");
      }

      const [completed] = await tx.execute(sql`
        UPDATE skipper_incoming_reply_queue
        SET status = 'sent',
            completedAt = UTC_TIMESTAMP()
        WHERE incomingId = ${incomingId}
          AND claimId = ${claimId}
          AND reservationId = ${reservationId}
          AND status = 'processing'
      `);

      if (
        (completed as unknown as { affectedRows?: number })
          .affectedRows !== 1
      ) {
        throw new Error("Queue finalization failed.");
      }
    }));

    return {
      status: "sent" as const,
      reservationId,
    };

  } catch {
    // Never automatically retry a potentially accepted message.
    await markSkipperIncomingReplyForReview(
      incomingId, claimId
    );

    return {
      status: "review" as const,
      reservationId,
    };
  }
}
