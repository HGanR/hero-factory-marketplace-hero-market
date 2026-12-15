import "server-only";

import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import {
  authorizeSkipperRecoveryAdministrator,
} from "./skipper-commercial-recovery-admin";

import {
  revalidateSkipperRecoveryAdministratorInTransaction,
} from "./skipper-commercial-recovery-admin-transaction";

import {
  inspectLockedSkipperRecoveryEvidence,
  type RecoveryTarget,
} from "./skipper-commercial-recovery-evidence";

import {
  insertSkipperRecoveryJournal,
  type RecoveryJournalEntry,
} from "./skipper-commercial-recovery-journal";

import {
  withSkipperCommercialDb,
} from "./skipper-commercial-db";

const UUID_V4 =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

const HEX_64 = /^[a-f0-9]{64}$/;

function normalizeTarget(
  target: RecoveryTarget
): RecoveryTarget {
  if (
    !target ||
    typeof target !== "object" ||
    Array.isArray(target)
  ) {
    throw new Error("RECOVERY_TARGET_INVALID");
  }

  const prototype = Object.getPrototypeOf(target);

  if (
    prototype !== Object.prototype &&
    prototype !== null
  ) {
    throw new Error("RECOVERY_TARGET_INVALID");
  }

  if (Reflect.ownKeys(target).length !== 3) {
    throw new Error("RECOVERY_TARGET_INVALID");
  }

  function read(key: string): unknown {
    const descriptor =
      Object.getOwnPropertyDescriptor(target, key);

    if (
      !descriptor ||
      !descriptor.enumerable ||
      !("value" in descriptor)
    ) {
      throw new Error("RECOVERY_TARGET_INVALID");
    }

    return descriptor.value;
  }

  const workflow = read("workflow");
  const claimId = read("claimId");

  if (
    typeof claimId !== "string" ||
    !UUID_V4.test(claimId)
  ) {
    throw new Error("RECOVERY_TARGET_INVALID");
  }

  if (workflow === "registration_outreach") {
    const memberId = read("memberId");

    if (
      typeof memberId !== "number" ||
      !Number.isSafeInteger(memberId) ||
      memberId <= 0
    ) {
      throw new Error("RECOVERY_TARGET_INVALID");
    }

    return { workflow, memberId, claimId };
  }

  if (workflow === "incoming_reply") {
    const incomingId = read("incomingId");

    if (
      typeof incomingId !== "string" ||
      !HEX_64.test(incomingId)
    ) {
      throw new Error("RECOVERY_TARGET_INVALID");
    }

    return { workflow, incomingId, claimId };
  }

  throw new Error("RECOVERY_WORKFLOW_UNSUPPORTED");
}

function restrictedDecision(
  action: string
): {
  decision: "held" | "rejected";
  reasonCode: string;
} {
  switch (action) {
    case "reject_inconsistent_evidence":
      return {
        decision: "rejected",
        reasonCode: "RECOVERY_EVIDENCE_REJECTED",
      };

    case "hold_for_reconciliation":
      return {
        decision: "held",
        reasonCode: "RECOVERY_RECONCILIATION_REQUIRED",
      };

    case "finalize_confirmed_delivery":
      return {
        decision: "held",
        reasonCode: "RECOVERY_CORRECTION_NOT_AUTHORIZED",
      };

    default:
      throw new Error("RECOVERY_DECISION_UNSUPPORTED");
  }
}

/**
 * Internal development coordinator.
 *
 * Permits journal-only hold and rejection decisions.
 * Does not authorize queue correction, scheduler release,
 * provider operations, or automatic retry.
 *
 * Not exposed through a production route.
 */
export async function coordinateSkipperDeliveryRecovery(
  request: NextRequest,
  suppliedTarget: RecoveryTarget,
  signal?: AbortSignal
) {
  const deadline = AbortSignal.timeout(10000);

  const cancellation = AbortSignal.any(
    signal
      ? [request.signal, signal, deadline]
      : [request.signal, deadline]
  );

  cancellation.throwIfAborted();

  const target = normalizeTarget(suppliedTarget);

  const authorization =
    await authorizeSkipperRecoveryAdministrator(
      request,
      cancellation
    );

  cancellation.throwIfAborted();

  if (!authorization.authorized) {
    throw new Error("RECOVERY_ADMIN_NOT_AUTHORIZED");
  }

  const administratorId = authorization.administratorId;
  const requestId = randomUUID();

  const result = await withSkipperCommercialDb(
    async db => {
      cancellation.throwIfAborted();

      return db.transaction(async transaction => {
        cancellation.throwIfAborted();

        const initialAdministrator =
          await revalidateSkipperRecoveryAdministratorInTransaction(
            transaction,
            request,
            administratorId,
            cancellation
          );

        cancellation.throwIfAborted();

        const evidence =
          await inspectLockedSkipperRecoveryEvidence(
            transaction,
            target,
            cancellation
          );

        cancellation.throwIfAborted();

        if (
          evidence.evidenceProjectionVersion !== 1 ||
          typeof evidence.evidenceDigest !== "string" ||
          !HEX_64.test(evidence.evidenceDigest) ||
          evidence.workflow !== target.workflow
        ) {
          throw new Error("RECOVERY_EVIDENCE_UNCONFIRMED");
        }

        const classification =
          restrictedDecision(evidence.decision.action);

        const entry: RecoveryJournalEntry = {
          requestId,
          administratorId,

          operation:
            target.workflow === "registration_outreach"
              ? "registration_reconciliation"
              : "incoming_reply_review",

          targetId:
            target.workflow === "registration_outreach"
              ? String(target.memberId)
              : target.incomingId,

          claimId: target.claimId,
          evidenceDigest: evidence.evidenceDigest,

          decision: classification.decision,
          reasonCode: classification.reasonCode,

          affectedRows: 0,
        };

        const journal =
          await insertSkipperRecoveryJournal(
            transaction,
            entry,
            cancellation
          );

        if (
          journal.status !== "inserted_in_transaction" ||
          journal.affectedRows !== 1
        ) {
          throw new Error("RECOVERY_JOURNAL_UNCONFIRMED");
        }

        cancellation.throwIfAborted();

        const finalAdministrator =
          await revalidateSkipperRecoveryAdministratorInTransaction(
            transaction,
            request,
            administratorId,
            cancellation
          );

        if (
          finalAdministrator.administratorId !==
            initialAdministrator.administratorId ||
          finalAdministrator.sessionExpiresAt !==
            initialAdministrator.sessionExpiresAt
        ) {
          throw new Error("RECOVERY_ADMIN_SESSION_CHANGED");
        }

        cancellation.throwIfAborted();

        return {
          requestId,
          operation: entry.operation,
          targetId: entry.targetId,
          decision: entry.decision,
          reasonCode: entry.reasonCode,
          evidenceDigest: entry.evidenceDigest,
          journalRows: 1 as const,
          affectedRows: 0 as const,
        };
      });
    },
    cancellation
  );

  return {
    ...result,
    mode: "restricted_journal_only" as const,
    commitConfirmed: true as const,
    historicalAuthorizationIndependentlyVerified:
      false as const,
    mutationAuthorized: false as const,
    queueCorrectionAllowed: false as const,
    ownershipReleased: false as const,
    ownershipReleaseAllowed: false as const,
    transmissionAllowed: false as const,
    automaticRetryAllowed: false as const,
    messagesSent: 0 as const,
  };
}
