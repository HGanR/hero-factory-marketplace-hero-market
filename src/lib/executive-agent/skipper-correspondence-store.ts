import "server-only";
import type {
  SkipperCommercialPilotScope,
} from "./skipper-commercial-pilot-scope";

import {
  requestsSkipperCorrespondenceSuppression,
} from "./skipper-correspondence-suppression";

import { createHash } from "node:crypto";

import {
  inspectSkipperLegacyCampaignOrigin,
} from "./skipper-legacy-campaign-origin-guard";
import {
  acquireSkipperIncomingMessageOwnership,
} from "./skipper-incoming-message-ownership";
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
): Promise<boolean> {
  signal.throwIfAborted();

  if (
    process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED !== "true"
  ) {
    throw new Error("SKIPPER correspondence synchronization disabled.");
  }

  const ownershipEnabled =
    process.env.SKIPPER_INCOMING_MESSAGE_OWNERSHIP_ENABLED === "true";

  const assertOwnershipMode = () => {
    signal.throwIfAborted();

    if (
      ownershipEnabled !== (
        process.env.SKIPPER_INCOMING_MESSAGE_OWNERSHIP_ENABLED === "true"
      )
    ) {
      throw new Error("SKIPPER incoming ownership mode changed.");
    }

    if (
      process.env.SKIPPER_CAMPAIGN_MESSAGE_PERSISTENCE_ENABLED === "true" &&
      !ownershipEnabled
    ) {
      throw new Error("SKIPPER shared incoming ownership required.");
    }
  };

  assertOwnershipMode();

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

  return await withSkipperCorrespondenceDb(signal, async isolated => {
    return await isolated.transaction(async db => {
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

      assertOwnershipMode();

      if (ownershipEnabled) {
        const origin = await inspectSkipperLegacyCampaignOrigin(
          db,
          message.gmailThreadId,
          signal
        );

        assertOwnershipMode();

        if (
          !Object.isFrozen(origin) ||
          origin.providerThreadId !== message.gmailThreadId ||
          origin.checkedInTransaction !== true ||
          origin.commitConfirmed !== false ||
          origin.ownershipAuthorized !== false ||
          origin.persistenceAuthorized !== false ||
          origin.replyAuthorized !== false ||
          origin.notificationAuthorized !== false ||
          origin.transmissionAuthorized !== false ||
          origin.ownershipReleaseAllowed !== false ||
          (
            origin.disposition !== "campaign_or_ambiguous" &&
            origin.disposition !== "no_campaign_origin_found"
          )
        ) {
          throw new Error("SKIPPER legacy campaign origin unconfirmed.");
        }

        if (
          process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED !== "true"
        ) {
          throw new Error("SKIPPER correspondence synchronization disabled.");
        }

        if (origin.disposition === "campaign_or_ambiguous") {
          return false;
        }

        const ownership = await acquireSkipperIncomingMessageOwnership(
          db,
          {
            mailboxKey: reservation.mailboxKey,
            agentId: message.agentId,
            providerMessageId: message.gmailMessageId,
            providerThreadId: message.gmailThreadId,
            ownerKind: "legacy",
            ownerRecordId: id,
            campaignRequestId: null,
          },
          signal
        );

        if (
          ownership.ownershipConfirmedInTransaction !== true ||
          ownership.commitConfirmed !== false ||
          ownership.replyAuthorized !== false ||
          ownership.notificationAuthorized !== false ||
          ownership.transmissionAuthorized !== false ||
          ownership.ownershipReleaseAllowed !== false
        ) {
          throw new Error("SKIPPER incoming ownership unconfirmed.");
        }
      }

      assertOwnershipMode();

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
          AND BINARY gmailThreadId = ${message.gmailThreadId}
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

      assertOwnershipMode();

      // Honor explicit opt-out requests independently of
      // commercial generation and automatic transmission.
      signal.throwIfAborted();

      if (
        association.classification === "THREAD_ADDRESS_MATCH" &&
        association.memberId !== null &&
        association.senderEmail &&
        association.outboundNotificationId &&
        (
          requestsSkipperCorrespondenceSuppression(
            message.subject
          ) ||
          requestsSkipperCorrespondenceSuppression(
            message.bodyText
          )
        )
      ) {
        const memberId = association.memberId;
        const recipientEmail = association.senderEmail;

        if (
          typeof memberId !== "number" ||
          !Number.isSafeInteger(memberId) ||
          memberId <= 0 ||
          typeof recipientEmail !== "string" ||
          recipientEmail.length > 254
        ) {
          throw new Error("Invalid suppression identity.");
        }

        await db.execute(sql`
          INSERT INTO skipper_correspondence_preferences (
            memberId,
            recipientEmail,
            consentRecordedAt,
            suppressedAt
          )
          VALUES (
            ${memberId},
            ${recipientEmail},
            NULL,
            UTC_TIMESTAMP()
          )
          ON DUPLICATE KEY UPDATE
            suppressedAt = CASE
              WHEN BINARY recipientEmail = ${recipientEmail}
              THEN COALESCE(suppressedAt, UTC_TIMESTAMP())
              ELSE suppressedAt
            END
        `);

        signal.throwIfAborted();

        const [suppressionRows] = await db.execute(sql`
          SELECT memberId
          FROM skipper_correspondence_preferences
          WHERE memberId = ${memberId}
            AND BINARY recipientEmail = ${recipientEmail}
            AND suppressedAt IS NOT NULL
          LIMIT 1
        `);

        if (
          !Array.isArray(suppressionRows) ||
          suppressionRows.length !== 1
        ) {
          throw new Error("Correspondence suppression not confirmed.");
        }
      }


      signal.throwIfAborted();

      if (
        process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED !== "true"
      ) {
        throw new Error("SKIPPER correspondence synchronization disabled.");
      }

      assertOwnershipMode();

      return true;
    });
  });
}

export async function syncSkipperCorrespondencePage(
  pageToken?: string,
  parentSignal?: AbortSignal,
  pilotScope?: SkipperCommercialPilotScope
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
      signal,
      pilotScope
    );

    signal.throwIfAborted();

    let processed = 0;

    for (const message of page.messages) {
      signal.throwIfAborted();

      await assertSkipperSyncReservation(reservation, signal);

      signal.throwIfAborted();

      const persisted = await persistSkipperIncomingMessage(
        message,
        reservation,
        signal
      );

      if (persisted === true) {
        processed++;
      }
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
