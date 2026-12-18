import "server-only";

import { sql } from "drizzle-orm";

import {
  withSkipperCommercialDb
} from "./skipper-commercial-db";

import {
  createGovernanceFingerprint,
  type GovernanceFingerprintInput
} from "./skipper-governance-fingerprint";

import {
  lockPendingGovernanceRequest
} from "./skipper-governance-journal-ownership";

import {
  parseSkipperDatabaseInteger
} from "./skipper-database-integer";

import {
  validateGovernanceReconciliationEvidence,
  type GovernanceReconciliationEvidence
} from "./skipper-governance-reconciliation-evidence";

export const GOVERNANCE_REJECTION_CODE =
  "EXECUTIVE_CANCELLED" as const;

type RejectedEvidence = Extract<
  GovernanceReconciliationEvidence,
  { status: "rejected" }
>;

export type DurableGovernanceRejection =
  Readonly<
    Omit<RejectedEvidence, "rejectionCode"> & {
      rejectionCode: typeof GOVERNANCE_REJECTION_CODE;
      rejectionCommitted: true;
    }
  >;

/**
 * Explicit executive cancellation only.
 *
 * The authenticated administrator must originate
 * from a trusted server-side session.
 *
 * Never invoke automatically following a timeout,
 * execution error, or uncertain transaction outcome.
 *
 * This operation cannot revoke an already committed
 * standing authorization.
 */
export async function rejectPendingGovernanceRequest(
  authenticatedAdminUserId: number,
  input: GovernanceFingerprintInput,
  cancellationConfirmed: boolean,
  signal?: AbortSignal
): Promise<DurableGovernanceRejection> {
  signal?.throwIfAborted();

  if (
    !Number.isSafeInteger(authenticatedAdminUserId) ||
    authenticatedAdminUserId <= 0 ||
    authenticatedAdminUserId > 2147483647
  ) {
    throw new Error("INVALID_ADMINISTRATOR");
  }

  if (cancellationConfirmed !== true) {
    throw new Error(
      "CANCELLATION_CONFIRMATION_REQUIRED"
    );
  }

  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    throw new Error("INVALID_GOVERNANCE_REQUEST");
  }

  const reviewed = Object.freeze({ ...input });

  if (
    reviewed.adminUserId !==
    authenticatedAdminUserId
  ) {
    throw new Error("EXECUTIVE_AUTHORITY_REQUIRED");
  }

  const expectedFingerprint =
    createGovernanceFingerprint(reviewed);

  if (!process.env.ADMIN_USERNAME?.trim()) {
    throw new Error(
      "EXECUTIVE_IDENTITY_UNAVAILABLE"
    );
  }

  signal?.throwIfAborted();

  const capture: {
    adapterEntered: boolean;
    transactionEntered: boolean;
    invalidInvocation: boolean;
    evidence: RejectedEvidence | null;
  } = {
    adapterEntered: false,
    transactionEntered: false,
    invalidInvocation: false,
    evidence: null
  };

  const result = await withSkipperCommercialDb(
    async db => {
      if (capture.adapterEntered) {
        capture.invalidInvocation = true;

        throw new Error(
          "DUPLICATE_REJECTION_INVOCATION"
        );
      }

      capture.adapterEntered = true;

      signal?.throwIfAborted();

      return await db.transaction(async tx => {
        if (capture.transactionEntered) {
          capture.invalidInvocation = true;

          throw new Error(
            "DUPLICATE_REJECTION_TRANSACTION"
          );
        }

        capture.transactionEntered = true;

        signal?.throwIfAborted();

        const ownership =
          await lockPendingGovernanceRequest(
            tx,
            reviewed,
            signal
          );

        if (
          ownership.status !== "pending" ||
          ownership.requestId !== reviewed.requestId ||
          ownership.adminUserId !==
            authenticatedAdminUserId ||
          ownership.workflow !== reviewed.workflow ||
          ownership.action !== reviewed.action ||
          ownership.requestFingerprint !==
            expectedFingerprint ||
          ownership.expectedAuthorityGeneration !==
            reviewed.expectedAuthorityGeneration
        ) {
          throw new Error(
            "INVALID_REJECTION_OWNERSHIP"
          );
        }

        signal?.throwIfAborted();

        const mutation = await tx.execute(sql`
          UPDATE skipper_governance_requests
          SET
            status = 'rejected',
            rejectionCode =
              ${GOVERNANCE_REJECTION_CODE},
            resolvedAt = UTC_TIMESTAMP()
          WHERE requestId = ${reviewed.requestId}
            AND adminUserId =
              ${authenticatedAdminUserId}
            AND workflow = ${reviewed.workflow}
            AND action = ${reviewed.action}
            AND requestFingerprint =
              ${expectedFingerprint}
            AND expectedAuthorityGeneration <=>
              ${reviewed.expectedAuthorityGeneration}
            AND status = 'pending'
            AND auditId IS NULL
            AND resultingAuthorityGeneration IS NULL
            AND rejectionCode IS NULL
            AND resolvedAt IS NULL
            AND createdAt <= UTC_TIMESTAMP()
        `);

        signal?.throwIfAborted();

        if (
          !Array.isArray(mutation) ||
          !mutation[0] ||
          typeof mutation[0] !== "object" ||
          Array.isArray(mutation[0]) ||
          parseSkipperDatabaseInteger(
            mutation[0].affectedRows
          ) !== 1
        ) {
          throw new Error(
            "UNCONFIRMED_JOURNAL_REJECTION"
          );
        }

        const readback = await tx.execute(sql`
          SELECT
            requestId,
            adminUserId,
            workflow,
            action,
            requestFingerprint,
            expectedAuthorityGeneration,
            status,
            auditId,
            resultingAuthorityGeneration,
            rejectionCode,
            UNIX_TIMESTAMP(createdAt)
              AS createdAfter,
            UNIX_TIMESTAMP(resolvedAt)
              AS resolvedAfter,
            UNIX_TIMESTAMP(UTC_TIMESTAMP())
              AS databaseNow
          FROM skipper_governance_requests
          WHERE requestId = ${reviewed.requestId}
            AND adminUserId =
              ${authenticatedAdminUserId}
          LIMIT 2
          FOR UPDATE
        `);

        signal?.throwIfAborted();

        if (
          !Array.isArray(readback) ||
          !Array.isArray(readback[0]) ||
          readback[0].length !== 1
        ) {
          throw new Error(
            "INVALID_REJECTION_READBACK"
          );
        }

        const evidence =
          validateGovernanceReconciliationEvidence(
            reviewed,
            readback[0],
            signal
          );

        if (
          evidence.status !== "rejected" ||
          evidence.terminal !== true ||
          evidence.auditVerified !== false ||
          evidence.rejectionCode !==
            GOVERNANCE_REJECTION_CODE ||
          evidence.requestFingerprint !==
            expectedFingerprint
        ) {
          throw new Error(
            "INVALID_REJECTION_EVIDENCE"
          );
        }

        signal?.throwIfAborted();

        capture.evidence = evidence;

        return evidence;
      });
    },
    signal
  );

  signal?.throwIfAborted();

  if (
    capture.invalidInvocation ||
    !capture.adapterEntered ||
    !capture.transactionEntered ||
    !capture.evidence ||
    result !== capture.evidence ||
    !Object.isFrozen(result) ||
    result.status !== "rejected" ||
    result.rejectionCode !==
      GOVERNANCE_REJECTION_CODE
  ) {
    throw new Error(
      "UNCONFIRMED_REJECTION_OUTCOME"
    );
  }

  signal?.throwIfAborted();

  return Object.freeze({
    ...result,
    rejectionCode: GOVERNANCE_REJECTION_CODE,
    rejectionCommitted: true as const
  });
}
