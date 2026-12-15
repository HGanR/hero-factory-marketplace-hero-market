import "server-only";

import { sql } from "drizzle-orm";
import type {
  withSkipperCommercialDb,
} from "./skipper-commercial-db";

type RecoveryDatabase =
  Parameters<
    Parameters<typeof withSkipperCommercialDb>[0]
  >[0];

type RecoveryTransaction =
  Parameters<
    Parameters<RecoveryDatabase["transaction"]>[0]
  >[0];

export type RecoveryJournalEntry = {
  requestId: string;
  administratorId: number;
  operation:
    | "registration_reconciliation"
    | "incoming_reply_review"
    | "scheduler_ownership_review";
  targetId: string;
  claimId: string | null;
  evidenceDigest: string;
  decision:
    | "held"
    | "rejected"
    | "registration_corrected";
  reasonCode: string;
  affectedRows: number;
};

const UUID_V4 =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

const HEX_64 = /^[a-f0-9]{64}$/;

const FIELDS = [
  "requestId",
  "administratorId",
  "operation",
  "targetId",
  "claimId",
  "evidenceDigest",
  "decision",
  "reasonCode",
  "affectedRows",
] as const;

function validUuid(value: unknown): value is string {
  return typeof value === "string"
    && UUID_V4.test(value);
}

function validPositiveInteger(
  value: unknown,
): value is number {
  return typeof value === "number"
    && Number.isSafeInteger(value)
    && value > 0;
}

function validMemberTarget(value: unknown): boolean {
  return typeof value === "string"
    && /^[1-9][0-9]{0,15}$/.test(value)
    && validPositiveInteger(Number(value))
    && String(Number(value)) === value;
}

function validateEntry(
  entry: RecoveryJournalEntry,
): void {
  if (
    !entry
    || typeof entry !== "object"
    || Array.isArray(entry)
    || Object.keys(entry).length !== FIELDS.length
    || !FIELDS.every(field =>
      Object.prototype.hasOwnProperty.call(entry, field)
    )
  ) {
    throw new Error("INVALID_RECOVERY_JOURNAL_ENTRY");
  }

  if (!validUuid(entry.requestId)) {
    throw new Error("INVALID_RECOVERY_REQUEST_ID");
  }

  if (!validPositiveInteger(entry.administratorId)) {
    throw new Error("INVALID_RECOVERY_ADMINISTRATOR");
  }

  if (
    typeof entry.evidenceDigest !== "string"
    || !HEX_64.test(entry.evidenceDigest)
  ) {
    throw new Error("INVALID_RECOVERY_EVIDENCE_DIGEST");
  }

  if (
    typeof entry.reasonCode !== "string"
    || !/^[A-Z][A-Z0-9_]{0,79}$/.test(entry.reasonCode)
  ) {
    throw new Error("INVALID_RECOVERY_REASON_CODE");
  }

  switch (entry.operation) {
    case "registration_reconciliation":
      if (
        !validMemberTarget(entry.targetId)
        || !validUuid(entry.claimId)
      ) {
        throw new Error("INVALID_REGISTRATION_TARGET");
      }
      break;

    case "incoming_reply_review":
      if (
        typeof entry.targetId !== "string"
        || !HEX_64.test(entry.targetId)
        || !validUuid(entry.claimId)
      ) {
        throw new Error("INVALID_INCOMING_REPLY_TARGET");
      }
      break;

    case "scheduler_ownership_review":
      if (
        !validUuid(entry.targetId)
        || entry.claimId !== null
      ) {
        throw new Error("INVALID_SCHEDULER_TARGET");
      }
      break;

    default:
      throw new Error("INVALID_RECOVERY_OPERATION");
  }

  switch (entry.decision) {
    case "held":
    case "rejected":
      if (entry.affectedRows !== 0) {
        throw new Error("INVALID_RECOVERY_AFFECTED_ROWS");
      }
      break;

    case "registration_corrected":
      if (
        entry.operation !== "registration_reconciliation"
        || entry.affectedRows !== 1
        || entry.reasonCode !==
          "CONFIRMED_REGISTRATION_QUEUE_CORRECTED"
      ) {
        throw new Error("INVALID_REGISTRATION_CORRECTION");
      }
      break;

    default:
      throw new Error("INVALID_RECOVERY_DECISION");
  }
}

/**
 * Internal transaction-bound journal insertion.
 *
 * Caller must establish administrator authorization,
 * trusted evidence, and applicable execution safeguards.
 *
 * Errors must escape the enclosing transaction callback.
 * Never suppress an insertion error or commit without
 * the required journal record.
 *
 * No independent connection, commit, retry, or send.
 */
export async function insertSkipperRecoveryJournal(
  transaction: RecoveryTransaction,
  entry: RecoveryJournalEntry,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();

  validateEntry(entry);

  const [result] = await transaction.execute(sql`
    INSERT INTO skipper_commercial_recovery_journal (
      requestId,
      administratorId,
      operation,
      targetId,
      claimId,
      evidenceDigest,
      decision,
      reasonCode,
      affectedRows,
      policyVersion,
      createdAt
    ) VALUES (
      ${entry.requestId},
      ${entry.administratorId},
      ${entry.operation},
      ${entry.targetId},
      ${entry.claimId},
      ${entry.evidenceDigest},
      ${entry.decision},
      ${entry.reasonCode},
      ${entry.affectedRows},
      1,
      UTC_TIMESTAMP()
    )
  `);

  if (
    !result
    || typeof result !== "object"
    || !("affectedRows" in result)
    || result.affectedRows !== 1
  ) {
    throw new Error("RECOVERY_JOURNAL_INSERT_UNCONFIRMED");
  }

  signal?.throwIfAborted();

  return {
    status: "inserted_in_transaction" as const,
    affectedRows: 1 as const,
    commitConfirmed: false as const,
    ownershipReleased: false as const,
    automaticRetryAllowed: false as const,
    messagesSent: 0 as const,
  };
}
