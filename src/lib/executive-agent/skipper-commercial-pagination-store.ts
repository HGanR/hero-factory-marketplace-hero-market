import "server-only";

import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import {
  withSkipperCommercialDb,
} from "./skipper-commercial-db";

import {
  getSkipperGoogleConfig,
} from "./skipper-google-config";

import type {
  SkipperPaginationCheckpoint,
} from "./skipper-commercial-pagination";

const LOCK_ID = "skipper-commercial";
const MAX_SCAN_AGE_SECONDS = 900;

function mailboxKey(scopeKey?: string): string {
  const mailbox = getSkipperGoogleConfig()
    .mailbox.trim().toLowerCase();

  if (!mailbox) {
    throw new Error("Mailbox identity unavailable.");
  }

  if (
    scopeKey !== undefined &&
    !/^[a-f0-9]{64}$/.test(scopeKey)
  ) {
    throw new Error("Invalid checkpoint scope.");
  }

  return createHash("sha256")
    .update(scopeKey
      ? JSON.stringify([mailbox, scopeKey])
      : mailbox)
    .digest("hex");
}

function emptyCheckpoint(): SkipperPaginationCheckpoint {
  return {
    nextPageToken: null,
    pagesProcessed: 0,
    messagesProcessed: 0,
  };
}

export async function loadSkipperPaginationCheckpoint(
  runId: string,
  scopeKey?: string,
  signal?: AbortSignal
): Promise<SkipperPaginationCheckpoint> {
  signal?.throwIfAborted();
  const key = mailboxKey(scopeKey);

  return withSkipperCommercialDb(db =>
    db.transaction(async tx => {
      const [owners] = await tx.execute(sql`
        SELECT l.ownerId
        FROM skipper_commercial_scheduler_lock l
        INNER JOIN skipper_commercial_scheduler_runs r
          ON r.runId = l.ownerId
        WHERE l.lockId = ${LOCK_ID}
          AND l.ownerId = ${runId}
          AND r.status = 'running'
        FOR UPDATE
      `);

      if (!Array.isArray(owners) || owners.length !== 1) {
        throw new Error("Pagination ownership unavailable.");
      }

      const [rows] = await tx.execute(sql`
        SELECT nextPageToken,
               pagesProcessed,
               messagesProcessed,
               CASE
                 WHEN scanStartedAt IS NOT NULL
                   AND scanStartedAt >= TIMESTAMPADD(
                     SECOND,
                     ${-MAX_SCAN_AGE_SECONDS},
                     UTC_TIMESTAMP()
                   )
                   AND scanStartedAt <= UTC_TIMESTAMP()
                 THEN 1 ELSE 0
               END AS fresh
        FROM skipper_commercial_sync_checkpoint
        WHERE mailboxKey = ${key}
        FOR UPDATE
      `);

      if (!Array.isArray(rows)) {
        throw new Error("Pagination storage unavailable.");
      }

      const row = rows[0] as {
        nextPageToken: string | null;
        pagesProcessed: number;
        messagesProcessed: number;
        fresh: number;
      } | undefined;

      if (
        row &&
        row.nextPageToken !== null &&
        Number(row.fresh) === 1
      ) {
        return {
          nextPageToken: row.nextPageToken,
          pagesProcessed: Number(row.pagesProcessed),
          messagesProcessed: Number(row.messagesProcessed),
        };
      }

      // Completed or expired scans restart from page one.
      await tx.execute(sql`
        INSERT INTO skipper_commercial_sync_checkpoint (
          mailboxKey,
          nextPageToken,
          scanStartedAt,
          pagesProcessed,
          messagesProcessed,
          updatedAt
        ) VALUES (
          ${key}, NULL, UTC_TIMESTAMP(), 0, 0,
          UTC_TIMESTAMP()
        )
        ON DUPLICATE KEY UPDATE
          nextPageToken = NULL,
          scanStartedAt = UTC_TIMESTAMP(),
          pagesProcessed = 0,
          messagesProcessed = 0,
          updatedAt = UTC_TIMESTAMP()
      `);

      return emptyCheckpoint();
    }),
    signal
  );
}

export async function persistSkipperPaginationCheckpoint(
  runId: string,
  checkpoint: SkipperPaginationCheckpoint,
  scopeKey?: string,
  signal?: AbortSignal
): Promise<void> {
  signal?.throwIfAborted();
  const key = mailboxKey(scopeKey);

  if (
    checkpoint.nextPageToken !== null &&
    (
      typeof checkpoint.nextPageToken !== "string" ||
      checkpoint.nextPageToken.length === 0 ||
      checkpoint.nextPageToken.length > 2048 ||
      /[\x00-\x1f\x7f]/.test(checkpoint.nextPageToken)
    )
  ) {
    throw new Error("Invalid pagination token.");
  }

  for (const count of [
    checkpoint.pagesProcessed,
    checkpoint.messagesProcessed,
  ]) {
    if (
      !Number.isSafeInteger(count) ||
      count < 0 ||
      count > 4294967295
    ) {
      throw new Error("Invalid pagination counter.");
    }
  }

  if (checkpoint.pagesProcessed < 1) {
    throw new Error("Invalid page progression.");
  }

  await withSkipperCommercialDb(db =>
    db.transaction(async tx => {
      const [owners] = await tx.execute(sql`
        SELECT l.ownerId
        FROM skipper_commercial_scheduler_lock l
        INNER JOIN skipper_commercial_scheduler_runs r
          ON r.runId = l.ownerId
        WHERE l.lockId = ${LOCK_ID}
          AND l.ownerId = ${runId}
          AND r.status = 'running'
        FOR UPDATE
      `);

      if (!Array.isArray(owners) || owners.length !== 1) {
        throw new Error("Pagination ownership lost.");
      }

      const [updated] = await tx.execute(sql`
        UPDATE skipper_commercial_sync_checkpoint
        SET nextPageToken = ${checkpoint.nextPageToken},
            pagesProcessed = ${checkpoint.pagesProcessed},
            messagesProcessed = ${checkpoint.messagesProcessed},
            updatedAt = UTC_TIMESTAMP()
        WHERE mailboxKey = ${key}
          AND pagesProcessed =
            ${checkpoint.pagesProcessed - 1}
          AND messagesProcessed <=
            ${checkpoint.messagesProcessed}
          AND messagesProcessed >=
            ${Math.max(0, checkpoint.messagesProcessed - 5)}
          AND scanStartedAt >= TIMESTAMPADD(
            SECOND,
            ${-MAX_SCAN_AGE_SECONDS},
            UTC_TIMESTAMP()
          )
          AND scanStartedAt <= UTC_TIMESTAMP()
      `);

      if (
        (updated as unknown as {
          affectedRows?: number
        }).affectedRows !== 1
      ) {
        throw new Error(
          "Pagination checkpoint rejected or expired."
        );
      }
    }),
    signal
  );
}
