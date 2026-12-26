import "server-only";

import { sql } from "drizzle-orm";

import type {
  inspectLockedSkipperRecoveryEvidence,
} from "./skipper-commercial-recovery-evidence";

import {
  isSkipperAuthorityGeneration,
} from "./skipper-authority-generation";

type ExecutionTransaction =
  Parameters<
    typeof inspectLockedSkipperRecoveryEvidence
  >[0];

const LOCK_ID = "skipper-commercial";

export type CampaignExecutionFence = Readonly<{
  runId: string;
  stage: "registration_outreach";
  ownershipVerified: true;
  schedulerLockedInTransaction: true;
  transmissionAuthorized: false;
  recoveryAuthorized: false;
  ownershipReleaseAllowed: false;
  commitConfirmed: false;
}>;

/**
 * Verify campaign execution ownership under the
 * caller's active database transaction.
 *
 * Lock ordering:
 *   1. Persistent scheduler ownership row.
 *   2. Corresponding execution journal row.
 *
 * Call before acquiring campaign-specific locks.
 *
 * This is an execution ownership primitive only.
 * It does not grant campaign authority, authorize
 * transmission, establish worker termination,
 * authorize recovery or release ownership.
 *
 * No independent connection, mutation, commit,
 * transmission or automatic retry.
 */
export async function
inspectLockedSkipperCampaignExecutionFence(
  transaction: ExecutionTransaction,
  runId: string,
  signal?: AbortSignal
): Promise<CampaignExecutionFence | null> {
  signal?.throwIfAborted();

  if (!isSkipperAuthorityGeneration(runId)) {
    return null;
  }

  const [owners] = await transaction.execute(sql`
    SELECT lockId, ownerId, acquiredAt
    FROM skipper_commercial_scheduler_lock
    WHERE lockId = ${LOCK_ID}
    LIMIT 2
    FOR UPDATE
  `);

  signal?.throwIfAborted();

  if (
    !Array.isArray(owners) ||
    owners.length !== 1
  ) return null;

  const ownerValue = owners[0];

  if (
    !ownerValue ||
    typeof ownerValue !== "object" ||
    Array.isArray(ownerValue)
  ) return null;

  const owner =
    ownerValue as Record<string, unknown>;

  if (
    owner.lockId !== LOCK_ID ||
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
    WHERE BINARY runId = ${runId}
      AND status = 'running'
      AND stage = 'registration_outreach'
      AND startedAt IS NOT NULL
      AND startedAt <= UTC_TIMESTAMP()
      AND completedAt IS NULL
    LIMIT 2
    FOR UPDATE
  `);

  signal?.throwIfAborted();

  if (
    !Array.isArray(runs) ||
    runs.length !== 1
  ) return null;

  const runValue = runs[0];

  if (
    !runValue ||
    typeof runValue !== "object" ||
    Array.isArray(runValue)
  ) return null;

  const run =
    runValue as Record<string, unknown>;

  if (
    run.runId !== runId ||
    run.status !== "running" ||
    run.stage !== "registration_outreach" ||
    run.startedAt == null ||
    run.completedAt !== null
  ) return null;

  signal?.throwIfAborted();

  return Object.freeze({
    runId,
    stage: "registration_outreach" as const,
    ownershipVerified: true as const,
    schedulerLockedInTransaction: true as const,
    transmissionAuthorized: false as const,
    recoveryAuthorized: false as const,
    ownershipReleaseAllowed: false as const,
    commitConfirmed: false as const,
  });
}
