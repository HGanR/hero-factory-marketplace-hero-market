import "server-only";

import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import {
  withSkipperCommercialDb,
} from "./skipper-commercial-db";

import type {
  SkipperCommercialCycleResult,
} from "./skipper-commercial-orchestrator";

const LOCK_ID = "skipper-commercial";

function affected(result: unknown): number {
  return (
    result as { affectedRows?: number }
  )?.affectedRows ?? 0;
}

function validateRunId(runId: string) {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(runId)) {
    throw new Error("Invalid scheduler execution identity.");
  }
}

export async function acquireSkipperCommercialExecution(
  signal?: AbortSignal
): Promise<string | null> {
  signal?.throwIfAborted();

  const runId = randomUUID();

  return withSkipperCommercialDb(db =>
    db.transaction(async tx => {

      await tx.execute(sql`
        INSERT INTO skipper_commercial_scheduler_lock
          (lockId, ownerId, acquiredAt)
        VALUES (${LOCK_ID}, NULL, NULL)
        ON DUPLICATE KEY UPDATE lockId = lockId
      `);

      const [claimed] = await tx.execute(sql`
        UPDATE skipper_commercial_scheduler_lock
        SET ownerId = ${runId},
            acquiredAt = UTC_TIMESTAMP()
        WHERE lockId = ${LOCK_ID}
          AND ownerId IS NULL
      `);

      if (affected(claimed) !== 1) return null;

      // Never begin another execution while an earlier
      // automatic transmission remains unresolved.
      const [unresolved] = await tx.execute(sql`
        SELECT 1 AS blocked
        FROM skipper_registration_outreach_queue
        WHERE status IN ('processing', 'review')

        UNION ALL

        SELECT 1 AS blocked
        FROM skipper_incoming_reply_queue
        WHERE status IN ('processing', 'review')

        UNION ALL

        SELECT 1 AS blocked
        FROM skipper_commercial_scheduler_runs
        WHERE status IN ('running', 'review')

        UNION ALL

        SELECT 1 AS blocked
        FROM email_notifications
        WHERE emailType = 'SKIPPER_OUTREACH'
          AND status = 'PENDING'

        LIMIT 1
      `);

      if (!Array.isArray(unresolved)) {
        throw new Error("Recovery inspection unavailable.");
      }

      if (unresolved.length > 0) {
        // Throwing rolls back the newly acquired lock.
        throw new Error("Commercial reconciliation required.");
      }

      const [journal] = await tx.execute(sql`
        INSERT INTO skipper_commercial_scheduler_runs
          (runId, status, stage, startedAt)
        VALUES (
          ${runId},
          'running',
          'initializing',
          UTC_TIMESTAMP()
        )
      `);

      if (affected(journal) !== 1) {
        throw new Error("Execution journal creation failed.");
      }

      return runId;
    }),
    signal
  );
}

export async function assertSkipperCommercialExecution(
  runId: string,
  signal?: AbortSignal
): Promise<void> {
  signal?.throwIfAborted();
  validateRunId(runId);

  await withSkipperCommercialDb(async db => {
    const [rows] = await db.execute(sql`
      SELECT l.ownerId
      FROM skipper_commercial_scheduler_lock l
      INNER JOIN skipper_commercial_scheduler_runs r
        ON r.runId = l.ownerId
      WHERE l.lockId = ${LOCK_ID}
        AND l.ownerId = ${runId}
        AND r.status = 'running'
      LIMIT 1
    `);

    if (!Array.isArray(rows) || rows.length !== 1) {
      throw new Error("Scheduler ownership unavailable.");
    }
  }, signal);
}

export async function recordSkipperCommercialStage(
  runId: string,
  stage: string,
  signal?: AbortSignal
): Promise<void> {
  signal?.throwIfAborted();
  validateRunId(runId);

  if (![
    "incoming_sync",
    "registration_outreach",
    "incoming_replies",
    "finalizing",
  ].includes(stage)) {
    throw new Error("Invalid execution stage.");
  }

  await withSkipperCommercialDb(db =>
    db.transaction(async tx => {
      const [owners] = await tx.execute(sql`
        SELECT ownerId
        FROM skipper_commercial_scheduler_lock
        WHERE lockId = ${LOCK_ID}
          AND ownerId = ${runId}
        FOR UPDATE
      `);

      if (!Array.isArray(owners) || owners.length !== 1) {
        throw new Error("Scheduler ownership lost.");
      }

      const [updated] = await tx.execute(sql`
        UPDATE skipper_commercial_scheduler_runs
        SET stage = ${stage}
        WHERE runId = ${runId}
          AND status = 'running'
      `);

      if (affected(updated) !== 1) {
        throw new Error("Execution stage recording failed.");
      }
    }),
    signal
  );
}

export async function finalizeSkipperCommercialExecution(
  runId: string,
  result: SkipperCommercialCycleResult
): Promise<void> {
  validateRunId(runId);

  if (!["completed", "deferred", "review"].includes(result.status)) {
    throw new Error("Invalid execution outcome.");
  }

  for (const count of [
    result.synchronizedCount,
    result.registrationSentCount,
    result.replySentCount,
    result.reviewCount,
  ]) {
    if (
      !Number.isSafeInteger(count) ||
      count < 0 ||
      count > 4294967295
    ) {
      throw new Error("Invalid execution counter.");
    }
  }

  if (
    !/^[A-Z_]{1,80}$/.test(result.outcomeCode) ||
    !/^[a-z_]{1,40}$/.test(result.stage)
  ) {
    throw new Error("Invalid execution metadata.");
  }

  await withSkipperCommercialDb(db =>
    db.transaction(async tx => {
      const [owners] = await tx.execute(sql`
        SELECT ownerId
        FROM skipper_commercial_scheduler_lock
        WHERE lockId = ${LOCK_ID}
          AND ownerId = ${runId}
        FOR UPDATE
      `);

      if (!Array.isArray(owners) || owners.length !== 1) {
        throw new Error("Scheduler ownership lost.");
      }

      const [updated] = await tx.execute(sql`
        UPDATE skipper_commercial_scheduler_runs
        SET status = ${result.status},
            stage = ${result.stage},
            completedAt = UTC_TIMESTAMP(),
            synchronizedCount = ${result.synchronizedCount},
            registrationSentCount = ${result.registrationSentCount},
            replySentCount = ${result.replySentCount},
            reviewCount = ${result.reviewCount},
            outcomeCode = ${result.outcomeCode}
        WHERE runId = ${runId}
          AND status = 'running'
      `);

      if (affected(updated) !== 1) {
        throw new Error("Execution finalization failed.");
      }

      // Uncertain executions retain exclusive ownership.
      if (result.status === "review") return;

      const [released] = await tx.execute(sql`
        UPDATE skipper_commercial_scheduler_lock
        SET ownerId = NULL,
            acquiredAt = NULL
        WHERE lockId = ${LOCK_ID}
          AND ownerId = ${runId}
      `);

      if (affected(released) !== 1) {
        throw new Error("Scheduler release failed.");
      }
    })
  );
}
