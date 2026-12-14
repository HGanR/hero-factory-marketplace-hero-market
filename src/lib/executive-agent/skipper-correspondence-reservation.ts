import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import {
  withSkipperCorrespondenceDb,
  SKIPPER_DB_CLEANUP_TIMEOUT_MS,
} from "./skipper-correspondence-db";

export const SKIPPER_SYNC_LEASE_SECONDS = 300;
export const SKIPPER_SYNC_COOLDOWN_SECONDS = 10;
export const SKIPPER_SYNC_READ_DEADLINE_MS = 45_000;
export const SKIPPER_SYNC_PAGE_SIZE = 5;

export type SkipperSyncReservation = {
  mailboxKey: string;
  ownerId: string;
};

export class SkipperSyncBusyError extends Error {
  constructor() {
    super("SKIPPER synchronization is busy or cooling down.");
    this.name = "SkipperSyncBusyError";
  }
}

function mailboxKey(mailbox: string): string {
  const normalized = mailbox.trim().toLowerCase();

  if (!normalized) {
    throw new Error("SKIPPER mailbox identity unavailable.");
  }

  return createHash("sha256")
    .update(normalized)
    .digest("hex");
}

export async function acquireSkipperSyncReservation(
  mailbox: string,
  signal: AbortSignal
): Promise<SkipperSyncReservation> {
  if (
    process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED !== "true"
  ) {
    throw new Error("SKIPPER synchronization disabled.");
  }

  signal.throwIfAborted();

  const key = mailboxKey(mailbox);
  const ownerId = randomUUID();

  const reservation: SkipperSyncReservation = {
    mailboxKey: key,
    ownerId,
  };

  try {
    await withSkipperCorrespondenceDb(signal, async db => {
      await db.execute(sql`
        INSERT INTO skipper_correspondence_sync_reservations (
          mailboxKey,
          ownerId,
          leaseExpiresAt,
          nextAllowedAt
        ) VALUES (
          ${key},
          ${ownerId},
          TIMESTAMPADD(
            SECOND,
            ${SKIPPER_SYNC_LEASE_SECONDS},
            CURRENT_TIMESTAMP(6)
          ),
          CURRENT_TIMESTAMP(6)
        )
        ON DUPLICATE KEY UPDATE mailboxKey = mailboxKey
      `);

      signal.throwIfAborted();

      await db.execute(sql`
        UPDATE skipper_correspondence_sync_reservations
        SET
          ownerId = ${ownerId},
          leaseExpiresAt = TIMESTAMPADD(
            SECOND,
            ${SKIPPER_SYNC_LEASE_SECONDS},
            CURRENT_TIMESTAMP(6)
          )
        WHERE mailboxKey = ${key}
          AND leaseExpiresAt <= CURRENT_TIMESTAMP(6)
          AND nextAllowedAt <= CURRENT_TIMESTAMP(6)
      `);

      signal.throwIfAborted();

      const result = await db.execute(sql`
        SELECT ownerId
        FROM skipper_correspondence_sync_reservations
        WHERE mailboxKey = ${key}
          AND ownerId = ${ownerId}
          AND leaseExpiresAt > CURRENT_TIMESTAMP(6)
        LIMIT 1
      `);

      const rows = result[0] as unknown as
        Array<{ ownerId: string }>;

      if (
        !Array.isArray(rows) ||
        rows.length !== 1 ||
        rows[0].ownerId !== ownerId
      ) {
        throw new SkipperSyncBusyError();
      }
    });

    signal.throwIfAborted();

    return reservation;
  } catch (acquisitionError) {
    // Acquisition may have reached the database before
    // cancellation or a transport failure was observed.
    // Cleanup is independently bounded and owner-specific.
    try {
      await releaseSkipperSyncReservation(reservation);
    } catch {
      // Preserve the original acquisition error.
      // Lease expiration remains the recovery fallback.
    }

    throw acquisitionError;
  }
}

export async function assertSkipperSyncReservation(
  reservation: SkipperSyncReservation,
  signal: AbortSignal
): Promise<void> {
  if (
    process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED !== "true"
  ) {
    throw new Error("SKIPPER synchronization disabled.");
  }

  await withSkipperCorrespondenceDb(signal, async db => {
    signal.throwIfAborted();

    const result = await db.execute(sql`
      SELECT ownerId
      FROM skipper_correspondence_sync_reservations
      WHERE mailboxKey = ${reservation.mailboxKey}
        AND ownerId = ${reservation.ownerId}
        AND leaseExpiresAt > CURRENT_TIMESTAMP(6)
      LIMIT 1
    `);

    const rows = result[0] as unknown as
      Array<{ ownerId: string }>;

    if (
      !Array.isArray(rows) ||
      rows.length !== 1 ||
      rows[0].ownerId !== reservation.ownerId
    ) {
      throw new Error("SKIPPER synchronization reservation lost.");
    }
  });
}

export async function releaseSkipperSyncReservation(
  reservation: SkipperSyncReservation
): Promise<void> {
  const cleanupSignal = AbortSignal.timeout(
    SKIPPER_DB_CLEANUP_TIMEOUT_MS
  );

  await withSkipperCorrespondenceDb(cleanupSignal, async db => {
    await db.execute(sql`
      UPDATE skipper_correspondence_sync_reservations
      SET
        ownerId = NULL,
        leaseExpiresAt = CURRENT_TIMESTAMP(6),
        nextAllowedAt = TIMESTAMPADD(
          SECOND,
          ${SKIPPER_SYNC_COOLDOWN_SECONDS},
          CURRENT_TIMESTAMP(6)
        )
      WHERE mailboxKey = ${reservation.mailboxKey}
        AND ownerId = ${reservation.ownerId}
    `);
  });
}
