import "server-only";

import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import {
  withSkipperCommercialDb,
} from "./skipper-commercial-db";

import type {
  SkipperCommercialCycleResult,
} from "./skipper-commercial-orchestrator";

import {
  inspectLockedSkipperCampaignAttemptReconciliation,
} from "./skipper-campaign-attempt-reconciliation";

import {
  inspectLockedSkipperCampaignIncomingScanReconciliation,
} from "./skipper-campaign-incoming-scan-reconciliation";

const LOCK_ID = "skipper-commercial";

type SchedulerTransaction = Parameters<
  typeof inspectLockedSkipperCampaignAttemptReconciliation
>[0];

/**
 * The campaign transmission attempt journal is required
 * for scheduler reconciliation.
 *
 * Missing schema or unavailable evidence must fail closed.
 * Disabling campaign execution does not bypass this guard.
 */
async function inspectCampaignAttemptHold(
  transaction: SchedulerTransaction,
  runId: string,
  signal?: AbortSignal
): Promise<boolean> {
  signal?.throwIfAborted();

  const evidence =
    await inspectLockedSkipperCampaignAttemptReconciliation(
      transaction,
      runId,
      signal
    );

  signal?.throwIfAborted();

  if (
    !evidence ||
    evidence.runId !== runId ||
    evidence.ownershipVerified !== true ||
    evidence.schedulerLockedInTransaction !== true ||
    typeof evidence.unresolvedAttemptsPresent !== "boolean" ||
    evidence.ownershipReleaseAllowed !== false ||
    evidence.automaticRetryAllowed !== false ||
    evidence.transmissionAuthorized !== false
  ) {
    throw new Error(
      "CAMPAIGN_ATTEMPT_RECONCILIATION_UNAVAILABLE"
    );
  }

  return evidence.unresolvedAttemptsPresent;
}

/**
 * Independently verify durable incoming scan holds.
 *
 * Campaign feature flags cannot bypass this guard.
 * Unavailable evidence prevents automatic release.
 */
async function inspectIncomingScanHold(
  transaction: SchedulerTransaction,
  runId: string,
  signal?: AbortSignal
) {
  signal?.throwIfAborted();

  const evidence =
    await inspectLockedSkipperCampaignIncomingScanReconciliation(
      transaction,
      runId,
      signal
    );

  signal?.throwIfAborted();

  if (
    !evidence ||
    !Object.isFrozen(evidence) ||
    evidence.runId !== runId ||
    evidence.ownershipVerified !== true ||
    evidence.schedulerLockedInTransaction !== true ||
    typeof evidence.unresolvedScansPresent !== "boolean" ||
    typeof evidence.currentRunReadyPresent !== "boolean" ||
    evidence.reconciliationEvidenceOnly !== true ||
    evidence.commitConfirmed !== false ||
    evidence.mailboxReadAuthorized !== false ||
    evidence.persistenceAuthorized !== false ||
    evidence.replyAuthorized !== false ||
    evidence.notificationAuthorized !== false ||
    evidence.transmissionAuthorized !== false ||
    evidence.recoveryAuthorized !== false ||
    evidence.ownershipReleaseAllowed !== false ||
    evidence.automaticRetryAllowed !== false
  ) {
    throw new Error(
      "CAMPAIGN_INCOMING_SCAN_RECONCILIATION_UNAVAILABLE"
    );
  }

  return evidence;
}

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
        FROM skipper_campaign_reply_queue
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

      // Inspect every persisted attempt while this
      // transaction owns the scheduler lock.
      if (
        await inspectCampaignAttemptHold(
          tx,
          runId,
          signal
        )
      ) {
        throw new Error(
          "CAMPAIGN_ATTEMPT_RECONCILIATION_REQUIRED"
        );
      }

      const scanHold =
        await inspectIncomingScanHold(
          tx,
          runId,
          signal
        );

      if (
        scanHold.unresolvedScansPresent ||
        scanHold.currentRunReadyPresent
      ) {
        throw new Error(
          "CAMPAIGN_INCOMING_SCAN_RECONCILIATION_REQUIRED"
        );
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

      if (
        await inspectCampaignAttemptHold(
          tx,
          runId,
          signal
        )
      ) {
        throw new Error(
          "CAMPAIGN_ATTEMPT_RECONCILIATION_REQUIRED"
        );
      }

      const scanHold =
        await inspectIncomingScanHold(
          tx,
          runId,
          signal
        );

      if (
        scanHold.unresolvedScansPresent ||
        scanHold.currentRunReadyPresent
      ) {
        throw new Error(
          "CAMPAIGN_INCOMING_SCAN_RECONCILIATION_REQUIRED"
        );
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

  const reviewedResult = Object.freeze({
    ...result
  });

  if (!["completed", "deferred", "review"].includes(reviewedResult.status)) {
    throw new Error("Invalid execution outcome.");
  }

  for (const count of [
    reviewedResult.synchronizedCount,
    reviewedResult.registrationSentCount,
    reviewedResult.replySentCount,
    reviewedResult.reviewCount,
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
    !/^[A-Z_]{1,80}$/.test(reviewedResult.outcomeCode) ||
    !/^[a-z_]{1,40}$/.test(reviewedResult.stage)
  ) {
    throw new Error("Invalid execution metadata.");
  }

  const forcedReview = await withSkipperCommercialDb(db =>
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

      // Explicit review outcomes already retain ownership.
      // Every requested successful release must independently
      // pass the attempt reconciliation inspection.
      const requiresReview =
        reviewedResult.status !== "review" &&
        await inspectCampaignAttemptHold(
          tx,
          runId
        );

      // A transmission hold already prevents release.
      // Otherwise independently inspect incoming work.
      const scanHold =
        reviewedResult.status !== "review" &&
        !requiresReview
          ? await inspectIncomingScanHold(
              tx,
              runId
            )
          : null;

      const validIncomingDeferral =
        reviewedResult.status === "deferred" &&
        reviewedResult.stage === "incoming_sync" &&
        reviewedResult.outcomeCode ===
          "INCOMING_SYNC_INCOMPLETE";

      const incomingRequiresReview =
        scanHold !== null &&
        (
          scanHold.unresolvedScansPresent ||
          (
            scanHold.currentRunReadyPresent &&
            !validIncomingDeferral
          )
        );

      // A claim can become uncertain before any provider intent is
      // written. Never release a processing or review reply claim.
      let replyQueueRequiresReview = false;
      if (reviewedResult.status !== "review" && !requiresReview && !incomingRequiresReview) {
        const [activeReplies] = await tx.execute(sql`
          SELECT 1 AS blocked
          FROM skipper_campaign_reply_queue
          WHERE status IN ('processing', 'review')
          LIMIT 1 FOR UPDATE
        `);
        if (!Array.isArray(activeReplies) || activeReplies.length > 1 ||
            (activeReplies.length === 1 &&
             Object.getOwnPropertyDescriptor(activeReplies[0] ?? {},"blocked")?.value !== 1 &&
             Object.getOwnPropertyDescriptor(activeReplies[0] ?? {},"blocked")?.value !== "1")) {
          throw new Error("CAMPAIGN_REPLY_QUEUE_RECONCILIATION_UNAVAILABLE");
        }
        replyQueueRequiresReview = activeReplies.length === 1;
      }

      const forcedReviewCode =
        requiresReview
          ? "CAMPAIGN_ATTEMPT_RECONCILIATION_REQUIRED"
          : incomingRequiresReview
            ? "CAMPAIGN_INCOMING_SCAN_RECONCILIATION_REQUIRED"
            : replyQueueRequiresReview
              ? "CAMPAIGN_REPLY_QUEUE_RECONCILIATION_REQUIRED"
              : null;

      const effectiveResult: SkipperCommercialCycleResult =
        forcedReviewCode !== null
          ? {
              ...reviewedResult,
              status: "review",
              outcomeCode: forcedReviewCode,
            }
          : reviewedResult;

      const [updated] = await tx.execute(sql`
        UPDATE skipper_commercial_scheduler_runs
        SET status = ${effectiveResult.status},
            stage = ${effectiveResult.stage},
            completedAt = UTC_TIMESTAMP(),
            synchronizedCount = ${effectiveResult.synchronizedCount},
            registrationSentCount = ${effectiveResult.registrationSentCount},
            replySentCount = ${effectiveResult.replySentCount},
            reviewCount = ${effectiveResult.reviewCount},
            outcomeCode = ${effectiveResult.outcomeCode}
        WHERE runId = ${runId}
          AND status = 'running'
      `);

      if (affected(updated) !== 1) {
        throw new Error("Execution finalization failed.");
      }

      // Uncertain executions retain exclusive ownership.
      if (effectiveResult.status === "review") {
        return forcedReviewCode;
      }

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

      return null;
    })
  );

  // A forced review was committed successfully and the
  // scheduler remains owned. Reject the caller's earlier
  // successful outcome rather than reporting completion.
  if (forcedReview) {
    throw new Error(forcedReview);
  }
}
