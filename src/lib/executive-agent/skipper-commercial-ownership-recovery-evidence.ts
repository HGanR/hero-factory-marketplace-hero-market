import "server-only";

import {
  createSkipperRecoveryEvidenceDigest,
} from "./skipper-commercial-recovery-digest";


import { sql } from "drizzle-orm";

import {
  withSkipperCommercialDb,
} from "./skipper-commercial-db";

import {
  evaluateSkipperOwnershipRecovery,
  type OwnershipRecoveryEvidence,
} from "./skipper-commercial-ownership-recovery-policy";

type OwnershipRow = {
  ownerId: unknown;
  runId: unknown;
  runStatus: unknown;
  registrationProcessingCount: unknown;
  registrationReviewCount: unknown;
  replyProcessingCount: unknown;
  replyReviewCount: unknown;
  pendingReservationCount: unknown;
  otherUnresolvedRunCount: unknown;
};

function validRunId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
      .test(value)
  );
}

function readIdentity(value: unknown): string | null {
  if (value === null) return null;

  if (!validRunId(value)) {
    throw new Error("Invalid persisted scheduler identity.");
  }

  return value;
}

function readCount(value: unknown): number {
  if (
    typeof value !== "number" &&
    !(typeof value === "string" && /^[0-9]+$/.test(value))
  ) {
    throw new Error("Invalid persisted reconciliation count.");
  }

  const count = Number(value);

  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error("Invalid persisted reconciliation count.");
  }

  return count;
}

/**
 * Read-only scheduler recovery inspection.
 *
 * Only persisted ownership and reconciliation counts
 * are derived from the current database schema.
 *
 * Worker termination, provider settlement, administrative
 * authorization and recovery journal availability remain
 * unverified until independent mechanisms are implemented.
 *
 * This function never authorizes lock release.
 */
export async function loadSkipperOwnershipRecoveryEvidence(
  expectedRunId: string,
  signal?: AbortSignal
) {
  signal?.throwIfAborted();

  if (!validRunId(expectedRunId)) {
    throw new Error("Invalid recovery execution identity.");
  }

  const rows = await withSkipperCommercialDb(async db => {
    const [result] = await db.execute(sql`
      SELECT
        l.ownerId AS ownerId,
        r.runId AS runId,
        r.status AS runStatus,

        (
          SELECT COUNT(*)
          FROM skipper_registration_outreach_queue
          WHERE status = 'processing'
        ) AS registrationProcessingCount,

        (
          SELECT COUNT(*)
          FROM skipper_registration_outreach_queue
          WHERE status = 'review'
        ) AS registrationReviewCount,

        (
          SELECT COUNT(*)
          FROM skipper_incoming_reply_queue
          WHERE status = 'processing'
        ) AS replyProcessingCount,

        (
          SELECT COUNT(*)
          FROM skipper_incoming_reply_queue
          WHERE status = 'review'
        ) AS replyReviewCount,

        (
          SELECT COUNT(*)
          FROM email_notifications
          WHERE emailType = 'SKIPPER_OUTREACH'
            AND status = 'PENDING'
        ) AS pendingReservationCount,

        (
          SELECT COUNT(*)
          FROM skipper_commercial_scheduler_runs
          WHERE status IN ('running', 'review')
            AND BINARY runId <> ${expectedRunId}
        ) AS otherUnresolvedRunCount

      FROM skipper_commercial_scheduler_lock l

      LEFT JOIN skipper_commercial_scheduler_runs r
        ON BINARY r.runId = BINARY l.ownerId

      WHERE l.lockId = 'skipper-commercial'

      LIMIT 2
    `);

    return result;
  }, signal);

  signal?.throwIfAborted();

  if (!Array.isArray(rows) || rows.length !== 1) {
    throw new Error("Unique scheduler evidence unavailable.");
  }

  const row = rows[0] as unknown as OwnershipRow;

  if (!row || typeof row !== "object") {
    throw new Error("Invalid scheduler evidence row.");
  }

  const persistedOwnerId = readIdentity(row.ownerId);
  const persistedRunId = readIdentity(row.runId);

  const evidence: OwnershipRecoveryEvidence = {
    expectedRunId,
    persistedOwnerId,
    persistedRunId,

    runStatus:
      typeof row.runStatus === "string"
        ? row.runStatus
        : "unknown",

    registrationProcessingCount:
      readCount(row.registrationProcessingCount),

    registrationReviewCount:
      readCount(row.registrationReviewCount),

    replyProcessingCount:
      readCount(row.replyProcessingCount),

    replyReviewCount:
      readCount(row.replyReviewCount),

    pendingReservationCount:
      readCount(row.pendingReservationCount),

    otherUnresolvedRunCount:
      readCount(row.otherUnresolvedRunCount),

    // No trusted termination or settlement mechanism
    // exists in the current persistence schema.

    executionDeadlineExpired: false,
    workerQuiescenceVerified: false,
    workerIdentityMatches: false,
    providerOperationsSettled: false,

    // These must be independently established by
    // a future authorized recovery coordinator.

    administratorAuthorizationVerified: false,
    transactionalJournalAvailable: false,
  };

  const evidenceDigest = createSkipperRecoveryEvidenceDigest(
    {
      operation: "scheduler_ownership_review",
      targetId: expectedRunId,
      claimId: null,
    },
    {
      projectionVersion: 1,
      persistedOwnerId,
      persistedRunId,
      runStatus: evidence.runStatus,
      registrationProcessingCount:
        evidence.registrationProcessingCount,
      registrationReviewCount:
        evidence.registrationReviewCount,
      replyProcessingCount:
        evidence.replyProcessingCount,
      replyReviewCount:
        evidence.replyReviewCount,
      pendingReservationCount:
        evidence.pendingReservationCount,
      otherUnresolvedRunCount:
        evidence.otherUnresolvedRunCount,
    }
  );

  signal?.throwIfAborted();

  return {
    mode: "read_only" as const,
    evidenceDigest,
    evidenceProjectionVersion: 1 as const,

    decision:
      evaluateSkipperOwnershipRecovery(evidence),

    persistedEvidence: {
      ownerPresent: persistedOwnerId !== null,

      ownerMatches:
        persistedOwnerId === expectedRunId,

      runMatches:
        persistedRunId === expectedRunId,

      runStatus: evidence.runStatus,

      registrationProcessingCount:
        evidence.registrationProcessingCount,

      registrationReviewCount:
        evidence.registrationReviewCount,

      replyProcessingCount:
        evidence.replyProcessingCount,

      replyReviewCount:
        evidence.replyReviewCount,

      pendingReservationCount:
        evidence.pendingReservationCount,

      otherUnresolvedRunCount:
        evidence.otherUnresolvedRunCount,
    },

    workerQuiescenceVerified: false as const,
    providerOperationsSettled: false as const,
    administratorAuthorizationVerified: false as const,
    transactionalJournalAvailable: false as const,

    transactionalRevalidationRequired: true as const,
    mutationAuthorized: false as const,
    ownershipReleased: false as const,
    messagesSent: 0 as const,
  };
}
