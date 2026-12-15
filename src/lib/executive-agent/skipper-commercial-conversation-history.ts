import "server-only";
import {
  decryptSkipperCorrespondence,
} from "./skipper-correspondence-encryption";

import { sql } from "drizzle-orm";
import { withSkipperCommercialDb } from "./skipper-commercial-db";

import {
  loadClaimedSkipperIncomingReply,
} from "./skipper-incoming-reply-queue";

export type SkipperConversationHistoryEntry = {
  direction: "incoming" | "outgoing";
  bodyText: string;
};

export async function loadSkipperCommercialConversationHistory(
  incomingId: string,
  claimId: string
): Promise<SkipperConversationHistoryEntry[]> {
  if (
    process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED !== "true" ||
    process.env.SKIPPER_LIVE_REPLY_DRAFT_ENABLED !== "true"
  ) {
    throw new Error("Conversation history disabled.");
  }

  const record = await loadClaimedSkipperIncomingReply(
    incomingId, claimId
  );

  if (!record) {
    throw new Error("Conversation authorization unavailable.");
  }


  const [rows] = await withSkipperCommercialDb(db => db.execute(sql`
    SELECT history.*
    FROM (
      SELECT
        e.id AS eventId,
        'outgoing' AS direction,
        e.body AS bodyText,
        NULL AS bodyEncrypted,
        e.sentAt AS eventAt
      FROM email_notifications e
      INNER JOIN skipper_incoming_correspondence currentMessage
        ON currentMessage.id = ${incomingId}
      WHERE e.userId = ${record.memberId}
        AND BINARY LOWER(TRIM(e.recipientEmail)) =
          ${record.senderEmail}
        AND e.emailType = 'SKIPPER_OUTREACH'
        AND e.status = 'SENT'
        AND e.sentAt IS NOT NULL
        AND e.sentAt < currentMessage.receivedAt
        AND CASE
          WHEN JSON_VALID(e.metadata)
          THEN JSON_UNQUOTE(
            JSON_EXTRACT(e.metadata, '$.gmailThreadId')
          )
          ELSE NULL
        END = ${record.gmailThreadId}

      UNION ALL

      SELECT
        previousMessage.id AS eventId,
        'incoming' AS direction,
        NULL AS bodyText,
        previousMessage.bodyEncrypted AS bodyEncrypted,
        previousMessage.receivedAt AS eventAt
      FROM skipper_incoming_correspondence previousMessage
      INNER JOIN skipper_incoming_correspondence currentMessage
        ON currentMessage.id = ${incomingId}
      WHERE previousMessage.agentId = currentMessage.agentId
        AND previousMessage.memberId = ${record.memberId}
        AND BINARY previousMessage.senderEmail =
          ${record.senderEmail}
        AND previousMessage.gmailThreadId =
          ${record.gmailThreadId}
        AND previousMessage.classification =
          'THREAD_ADDRESS_MATCH'
        AND previousMessage.id <> ${incomingId}
        AND previousMessage.receivedAt <
          currentMessage.receivedAt
    ) history
    ORDER BY history.eventAt DESC, history.eventId DESC
    LIMIT 6
  `));

  if (!Array.isArray(rows)) {
    throw new Error("Conversation history unavailable.");
  }

  const history: SkipperConversationHistoryEntry[] = [];

  for (const row of [...rows].reverse()) {
    const entry = row as {
      eventId?: unknown;
      direction?: unknown;
      bodyText?: unknown;
      bodyEncrypted?: unknown;
    };

    let bodyText: unknown;

    if (entry.direction === "outgoing") {
      bodyText = entry.bodyText;

    } else if (entry.direction === "incoming") {
      if (
        typeof entry.eventId !== "string" ||
        !/^[a-f0-9]{64}$/.test(entry.eventId) ||
        typeof entry.bodyEncrypted !== "string"
      ) {
        throw new Error("Invalid historical correspondence.");
      }

      const decrypted = JSON.parse(
        decryptSkipperCorrespondence(
          entry.bodyEncrypted,
          entry.eventId
        )
      );

      bodyText = decrypted.bodyText;

    } else {
      throw new Error("Invalid correspondence direction.");
    }

    if (
      typeof bodyText !== "string" ||
      !bodyText.trim()
    ) continue;

    history.push({
      direction: entry.direction,
      bodyText: bodyText.slice(0, 4000),
    });
  }

  const confirmed = await loadClaimedSkipperIncomingReply(
    incomingId, claimId
  );

  if (
    !confirmed ||
    confirmed.memberId !== record.memberId ||
    confirmed.senderEmail !== record.senderEmail ||
    confirmed.gmailThreadId !== record.gmailThreadId ||
    confirmed.gmailMessageId !== record.gmailMessageId ||
    confirmed.authorizedBy !== record.authorizedBy
  ) {
    throw new Error("Conversation authorization changed.");
  }

  return history;
}
