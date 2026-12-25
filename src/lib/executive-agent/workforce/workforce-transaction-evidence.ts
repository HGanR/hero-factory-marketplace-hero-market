import "server-only";

import {
  classifyWorkforceWriteOutcome,
  type WorkforceWriteOutcome,
} from "./workforce-write-outcome";

import {
  withWorkforceVerificationDeadline,
  WorkforceVerificationTimeoutError,
} from "./workforce-database-deadline";

export type WorkforceTransactionPort = {
  beginTransaction(): Promise<void>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
  end(): Promise<void>;
  destroy(): void;
};

// A transaction connection is exclusively owned by
// its first collector invocation and is never reusable.
const claimedConnections = new WeakSet<object>();

type CommitEvidence =
  | "none"
  | "acknowledged"
  | "definitively-rejected"
  | "unknown";

type CleanupEvidence =
  | "not-required"
  | "completed"
  | "failed"
  | "unknown";

/**
 * Internal transaction lifecycle foundation.
 *
 * Requires a trusted, exclusively owned connection.
 * The mutation callback must execute only the intended
 * transactional DML statement and return affectedRows.
 *
 * DDL, implicit commits, nested transactions, external
 * side effects and caller-supplied SQL are prohibited.
 *
 * This module does not verify database identity,
 * authenticate administrators or authorize mutations.
 *
 * Not connected to any production or live write path.
 */
export async function collectWorkforceTransactionEvidence(
  connection: WorkforceTransactionPort,
  mutate: () => Promise<unknown>
): Promise<WorkforceWriteOutcome> {
  if (
    typeof connection !== "object" ||
    connection === null ||
    claimedConnections.has(connection)
  ) {
    // Do not close or destroy a connection belonging
    // to another transaction collector.
    return classifyWorkforceWriteOutcome({
      mutationDispatched: false,
      commitEvidence: "none",
      cleanup: "not-required",
    });
  }

  // Claim synchronously before the first await.
  // Never release the claim, including after failures.
  claimedConnections.add(connection);

  let mutationDispatched = false;
  let commitEvidence: CommitEvidence = "none";
  let cleanup: CleanupEvidence = "unknown";

  let transactionStarted = false;
  let commitAttempted = false;
  let forceDestroy = false;

  try {
    await withWorkforceVerificationDeadline(
      () => connection.beginTransaction()
    );

    transactionStarted = true;
    mutationDispatched = true;

    const affectedRows =
      await withWorkforceVerificationDeadline(
        mutate
      );

    if (affectedRows !== 1) {
      throw new Error(
        "Unexpected workforce mutation result."
      );
    }

    commitAttempted = true;

    await withWorkforceVerificationDeadline(
      () => connection.commit()
    );

    commitEvidence = "acknowledged";
    transactionStarted = false;

  } catch (error) {
    if (
      error instanceof WorkforceVerificationTimeoutError
    ) {
      // A Promise deadline does not cancel pending SQL.
      // Never queue rollback or commit behind an operation
      // whose completion has not been established.
      commitEvidence = mutationDispatched
        ? "unknown"
        : "none";

      forceDestroy = true;

    } else if (commitAttempted) {
      // Once commit has been dispatched, an error
      // cannot establish that the transaction failed.
      commitEvidence = "unknown";
      forceDestroy = true;

    } else if (transactionStarted) {
      try {
        await withWorkforceVerificationDeadline(
          () => connection.rollback()
        );

        commitEvidence = "definitively-rejected";
        transactionStarted = false;

      } catch {
        commitEvidence = "unknown";
        forceDestroy = true;
      }

    } else {
      // A failed BEGIN may leave connection state
      // uncertain, but no mutation was dispatched.
      forceDestroy = true;
    }
  }

  if (!forceDestroy) {
    try {
      await withWorkforceVerificationDeadline(
        () => connection.end()
      );

      cleanup = "completed";

    } catch {
      cleanup = "failed";
      forceDestroy = true;
    }
  }

  if (forceDestroy) {
    cleanup = "failed";

    try {
      connection.destroy();
    } catch {
      // Never expose sensitive driver information.
    }
  }

  return classifyWorkforceWriteOutcome({
    mutationDispatched,
    commitEvidence,
    cleanup,
  });
}
