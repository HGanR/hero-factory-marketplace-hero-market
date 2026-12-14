import "server-only";
import { createHash } from "node:crypto";
import {
  acquireSkipperSyncReservation,
  assertSkipperSyncReservation,
  releaseSkipperSyncReservation,
  SKIPPER_SYNC_READ_DEADLINE_MS,
  type SkipperSyncReservation,
} from "./skipper-correspondence-reservation";
import { and, eq, sql } from "drizzle-orm";
import {
  withSkipperCorrespondenceDb,
} from "./skipper-correspondence-db";
import {
  marketplaceUsers,
  emailNotifications,
} from "@/lib/db/schema";

import {
  getSkipperGoogleConfig,
} from "./skipper-google-config";

import {
  associateSkipperCorrespondence,
  normalizeCorrespondenceAddress,
  type CorrespondenceOutbound,
} from "./skipper-correspondence-identity";

import {
  encryptSkipperCorrespondence,
} from "./skipper-correspondence-encryption";

import {
  readSkipperIncomingMail,
  type SkipperIncomingMessage,
} from "./skipper-incoming-mail";

export function skipperCorrespondenceId(
  agentId: string,
  gmailMessageId: string
): string {
  return createHash("sha256")
    .update(JSON.stringify([agentId, gmailMessageId]))
    .digest("hex");
}

async function persistSkipperIncomingMessage(
  message: SkipperIncomingMessage,
  reservation: SkipperSyncReservation,
  signal: AbortSignal
): Promise<void> {
  signal.throwIfAborted();

  if (
    process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED !== "true"
  ) {
    throw new Error("SKIPPER correspondence synchronization disabled.");
  }

  const config = getSkipperGoogleConfig();

  const expectedMailboxKey = createHash("sha256")
    .update(config.mailbox.trim().toLowerCase())
    .digest("hex");

  if (reservation.mailboxKey !== expectedMailboxKey) {
    throw new Error("SKIPPER reservation mailbox mismatch.");
  }

  await assertSkipperSyncReservation(reservation, signal);

  signal.throwIfAborted();

  if (message.agentId !== config.agentId) {
    throw new Error("SKIPPER correspondence identity mismatch.");
  }

  const id = skipperCorrespondenceId(
    message.agentId,
    message.gmailMessageId
  );

  const bodyEncrypted = encryptSkipperCorrespondence(
    JSON.stringify({
      senderHeader: message.senderHeader,
      subject: message.subject,
      bodyText: message.bodyText,
    }),
    id
  );

  const sender = normalizeCorrespondenceAddress(
    message.senderHeader
  );

  await withSkipperCorrespondenceDb(signal, async isolated => {
    await isolated.transaction(async db => {
      const members = sender
        ? await db.select({
            id: marketplaceUsers.id,
            email: marketplaceUsers.email,
          })
          .from(marketplaceUsers)
          .where(sql`
            LOWER(TRIM(${marketplaceUsers.email})) = ${sender}
          `)
          .limit(2)
        : [];

      signal.throwIfAborted();

      const records = await db.select({
        id: emailNotifications.id,
        memberId: emailNotifications.userId,
        recipientEmail: emailNotifications.recipientEmail,
        metadata: emailNotifications.metadata,
      })
        .from(emailNotifications)
        .where(and(
          eq(emailNotifications.emailType, "SKIPPER_OUTREACH"),
          eq(emailNotifications.status, "SENT"),
          sql`
            CASE
              WHEN JSON_VALID(${emailNotifications.metadata})
              THEN JSON_UNQUOTE(
                JSON_EXTRACT(
                  ${emailNotifications.metadata},
                  '$.gmailThreadId'
                )
              )
              ELSE NULL
            END = ${message.gmailThreadId}
          `
        ));

      const outbound: CorrespondenceOutbound[] = [];

      for (const record of records) {
        outbound.push({
          id: record.id,
          memberId: record.memberId ?? -1,
          recipientEmail: record.recipientEmail,
          gmailThreadId: message.gmailThreadId,
        });
      }

      const association = associateSkipperCorrespondence(
        message.senderHeader,
        message.gmailThreadId,
        members,
        outbound
      );

      signal.throwIfAborted();

      if (
        process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED !== "true"
      ) {
        throw new Error("SKIPPER correspondence synchronization disabled.");
      }

      const fence = await db.execute(sql`
        UPDATE skipper_correspondence_sync_reservations
        SET writeFence = writeFence + 1
        WHERE mailboxKey = ${reservation.mailboxKey}
          AND ownerId = ${reservation.ownerId}
          AND leaseExpiresAt > CURRENT_TIMESTAMP(6)
      `);

      const fenceOutcome = fence[0] as unknown as {
        affectedRows?: number;
      };

      if (fenceOutcome?.affectedRows !== 1) {
        throw new Error("SKIPPER transaction fence rejected.");
      }

      signal.throwIfAborted();

      if (
        process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED !== "true"
      ) {
        throw new Error("SKIPPER correspondence synchronization disabled.");
      }

      const result = await db.execute(sql`
        INSERT INTO skipper_incoming_correspondence (
          id,
          agentId,
          gmailMessageId,
          gmailThreadId,
          senderEmail,
          memberId,
          outboundNotificationId,
          subject,
          bodyEncrypted,
          receivedAt,
          classification,
          reviewStatus
        )
        SELECT
          ${id},
          ${message.agentId},
          ${message.gmailMessageId},
          ${message.gmailThreadId},
          ${association.senderEmail ?? ""},
          ${association.memberId},
          ${association.outboundNotificationId},
          ${"[Encrypted subject]"},
          ${bodyEncrypted},
          ${message.receivedAt},
          ${association.classification},
          ${"PENDING"}
        FROM skipper_correspondence_sync_reservations AS lease
        WHERE lease.mailboxKey = ${reservation.mailboxKey}
          AND lease.ownerId = ${reservation.ownerId}
          AND lease.leaseExpiresAt > CURRENT_TIMESTAMP(6)
        ON DUPLICATE KEY UPDATE
          skipper_incoming_correspondence.id =
            skipper_incoming_correspondence.id
      `);

      const outcome = result[0] as unknown as {
        affectedRows?: number;
      };

      if (
        !outcome ||
        typeof outcome.affectedRows !== "number"
      ) {
        throw new Error("SKIPPER persistence outcome unavailable.");
      }

      // Confirm persistence inside the fenced transaction.
      signal.throwIfAborted();

      const confirmation = await db.execute(sql`
        SELECT id
        FROM skipper_incoming_correspondence
        WHERE id = ${id}
          AND agentId = ${message.agentId}
          AND gmailMessageId = ${message.gmailMessageId}
        LIMIT 1
      `);

      const confirmed = confirmation[0] as unknown as
        Array<{ id: string }>;

      if (
        !Array.isArray(confirmed) ||
        confirmed.length !== 1 ||
        confirmed[0].id !== id
      ) {
        throw new Error("SKIPPER correspondence persistence not confirmed.");
      }

      signal.throwIfAborted();

      if (
        process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED !== "true"
      ) {
        throw new Error("SKIPPER correspondence synchronization disabled.");
      }

    });
  });
}

export async function syncSkipperCorrespondencePage(
  pageToken?: string,
  parentSignal?: AbortSignal
): Promise<{
  processed: number;
  nextPageToken: string | null;
}> {

  if (
    process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED !== "true"
  ) {
    throw new Error("SKIPPER correspondence synchronization disabled.");
  }

  parentSignal?.throwIfAborted();

  // Validate encryption configuration before mailbox access.
  encryptSkipperCorrespondence("", "configuration-check");

  const config = getSkipperGoogleConfig();

  const deadline = AbortSignal.timeout(
    SKIPPER_SYNC_READ_DEADLINE_MS
  );

  const signal = parentSignal
    ? AbortSignal.any([parentSignal, deadline])
    : deadline;

  signal.throwIfAborted();

  const reservation = await acquireSkipperSyncReservation(
    config.mailbox,
    signal
  );

  try {
    await assertSkipperSyncReservation(reservation, signal);

    const page = await readSkipperIncomingMail(
      pageToken,
      signal
    );

    signal.throwIfAborted();

    let processed = 0;

    for (const message of page.messages) {
      signal.throwIfAborted();

      await assertSkipperSyncReservation(reservation, signal);

      signal.throwIfAborted();

      await persistSkipperIncomingMessage(
        message,
        reservation,
        signal
      );

      processed++;
    }

    signal.throwIfAborted();

    return {
      processed,
      nextPageToken: page.nextPageToken,
    };
  } finally {
    // Cleanup must remain independent of request cancellation.
    await releaseSkipperSyncReservation(reservation);
  }
}
