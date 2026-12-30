import "server-only";

import { sql } from "drizzle-orm";

import type {
  inspectLockedSkipperCampaignExecutionFence,
} from "./skipper-campaign-execution-fence";

import {
  isSkipperAuthorityGeneration,
} from "./skipper-authority-generation";

type IncomingTransaction = Parameters<
  typeof inspectLockedSkipperCampaignExecutionFence
>[0];

export type CampaignIncomingStage =
  | "incoming_sync"
  | "incoming_replies";

export type CampaignIncomingExecutionFence =
  Readonly<{
    runId: string;
    stage: CampaignIncomingStage;
    ownershipVerified: true;
    schedulerLockedInTransaction: true;
    incomingReadAuthorized: false;
    replyAuthorized: false;
    notificationAuthorized: false;
    transmissionAuthorized: false;
    recoveryAuthorized: false;
    ownershipReleaseAllowed: false;
    commitConfirmed: false;
  }>;

function singleRow(
  rows: unknown
): Record<string, unknown> | null {
  if (
    !Array.isArray(rows) ||
    rows.length !== 1
  ) return null;

  const row = rows[0];

  if (
    !row ||
    typeof row !== "object" ||
    Array.isArray(row)
  ) return null;

  return row as Record<string, unknown>;
}

/**
 * Verify scheduler ownership for a specific incoming stage
 * under the caller's active transaction.
 *
 * Scheduler row first, execution journal second.
 *
 * This verifies execution ownership only. Campaign
 * authorization, provider thread association and
 * permission scope require independent verification.
 *
 * No independent connection, mutation, mailbox access,
 * transmission, notification, ownership release or retry.
 */
export async function
inspectLockedSkipperCampaignIncomingExecutionFence(
  transaction: IncomingTransaction,
  runId: string,
  stage: CampaignIncomingStage,
  signal?: AbortSignal
): Promise<CampaignIncomingExecutionFence | null> {
  signal?.throwIfAborted();

  if (
    !isSkipperAuthorityGeneration(runId) ||
    (
      stage !== "incoming_sync" &&
      stage !== "incoming_replies"
    )
  ) return null;

  const [owners] = await transaction.execute(sql`
    SELECT
      lockId,
      ownerId,
      acquiredAt

    FROM skipper_commercial_scheduler_lock

    WHERE lockId = 'skipper-commercial'
      AND BINARY ownerId = BINARY ${runId}
      AND acquiredAt IS NOT NULL
      AND acquiredAt <= UTC_TIMESTAMP()

    LIMIT 2
    FOR UPDATE
  `);

  signal?.throwIfAborted();

  const owner = singleRow(owners);

  if (
    !owner ||
    owner.lockId !== "skipper-commercial" ||
    owner.ownerId !== runId ||
    owner.acquiredAt == null
  ) return null;

  const [runs] = await transaction.execute(sql`
    SELECT
      runId,
      status,
      stage,
      startedAt,
      completedAt

    FROM skipper_commercial_scheduler_runs

    WHERE BINARY runId = BINARY ${runId}
      AND status = 'running'
      AND BINARY stage = BINARY ${stage}
      AND startedAt IS NOT NULL
      AND startedAt <= UTC_TIMESTAMP()
      AND completedAt IS NULL

    LIMIT 2
    FOR UPDATE
  `);

  signal?.throwIfAborted();

  const execution = singleRow(runs);

  if (
    !execution ||
    execution.runId !== runId ||
    execution.status !== "running" ||
    execution.stage !== stage ||
    execution.startedAt == null ||
    execution.completedAt !== null
  ) return null;

  signal?.throwIfAborted();

  return Object.freeze({
    runId,
    stage,
    ownershipVerified: true as const,
    schedulerLockedInTransaction: true as const,
    incomingReadAuthorized: false as const,
    replyAuthorized: false as const,
    notificationAuthorized: false as const,
    transmissionAuthorized: false as const,
    recoveryAuthorized: false as const,
    ownershipReleaseAllowed: false as const,
    commitConfirmed: false as const,
  });
}


/**
 * Read-only fence for a finalized, incoming-only interruption. It never
 * turns a review execution back into a running execution. The recovery
 * transaction must independently verify the scan and all delivery holds.
 */
export async function inspectLockedSkipperInterruptedIncomingFence(
  transaction: IncomingTransaction,
  runId: string,
  signal?: AbortSignal
): Promise<CampaignIncomingExecutionFence | null> {
  signal?.throwIfAborted();
  if (!isSkipperAuthorityGeneration(runId)) return null;
  const [owners] = await transaction.execute(sql`
    SELECT lockId, ownerId, acquiredAt
    FROM skipper_commercial_scheduler_lock
    WHERE lockId = 'skipper-commercial' AND BINARY ownerId = BINARY ${runId}
      AND acquiredAt IS NOT NULL AND acquiredAt <= UTC_TIMESTAMP()
    LIMIT 2 FOR UPDATE
  `);
  signal?.throwIfAborted();
  const owner = singleRow(owners);
  if (!owner || owner.lockId !== "skipper-commercial" || owner.ownerId !== runId ||
      owner.acquiredAt == null) return null;

  // Wait beyond the maximum normal execution lifetime. A running or
  // cancelled run, a later-stage failure, or unknown transmission counts
  // cannot be recovered by this narrow incoming-only workflow.
  const [runs] = await transaction.execute(sql`
    SELECT runId, status, stage, outcomeCode
    FROM skipper_commercial_scheduler_runs
    WHERE BINARY runId = BINARY ${runId}
      AND status = 'review' AND stage = 'incoming_sync'
      AND outcomeCode = 'EXECUTION_INTERRUPTED'
      AND startedAt IS NOT NULL AND completedAt IS NOT NULL
      AND completedAt >= startedAt
      AND completedAt <= UTC_TIMESTAMP() - INTERVAL 3 MINUTE
      AND synchronizedCount = 0 AND registrationSentCount = 0
      AND replySentCount = 0 AND reviewCount = 0
    LIMIT 2 FOR UPDATE
  `);
  signal?.throwIfAborted();
  const execution = singleRow(runs);
  if (!execution || execution.runId !== runId || execution.status !== "review" ||
      execution.stage !== "incoming_sync" || execution.outcomeCode !== "EXECUTION_INTERRUPTED") return null;
  return Object.freeze({
    runId, stage: "incoming_sync" as const, ownershipVerified: true as const,
    schedulerLockedInTransaction: true as const, incomingReadAuthorized: false as const,
    replyAuthorized: false as const, notificationAuthorized: false as const,
    transmissionAuthorized: false as const, recoveryAuthorized: false as const,
    ownershipReleaseAllowed: false as const, commitConfirmed: false as const,
  });
}
