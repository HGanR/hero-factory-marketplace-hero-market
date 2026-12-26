import "server-only";

import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";

import type {
  inspectLockedSkipperRecoveryEvidence,
} from "./skipper-commercial-recovery-evidence";

type RecoveryTransaction = Parameters<
  typeof inspectLockedSkipperRecoveryEvidence
>[0];

export type SkipperCampaignRecoveryJournalEntry = {
  requestId: string;
  campaignRequestId: string;
  authorityGeneration: string;
  registrationClaimId: string;
  reservationId: string;
  memberId: number;
  originalAdministratorId: number;
  recoveryAdministratorId: number;
  evidenceDigest: string;
};

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

const DIGEST = /^[a-f0-9]{64}$/;

const ENTRY_KEYS = [
  "requestId",
  "campaignRequestId",
  "authorityGeneration",
  "registrationClaimId",
  "reservationId",
  "memberId",
  "originalAdministratorId",
  "recoveryAdministratorId",
  "evidenceDigest",
] as const;

function invalid(): never {
  throw new Error(
    "Invalid SKIPPER campaign recovery journal entry."
  );
}

function validAdministratorId(
  value: unknown
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= 2147483647
  );
}

function reservationIdForMember(
  memberId: number
): string {
  return "skipper-" + createHash("sha256")
    .update(JSON.stringify([memberId, "initial"]))
    .digest("hex");
}

function normalizeEntry(
  input: SkipperCampaignRecoveryJournalEntry
): Readonly<SkipperCampaignRecoveryJournalEntry> {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) invalid();

  const prototype = Object.getPrototypeOf(input);

  if (
    prototype !== Object.prototype &&
    prototype !== null
  ) invalid();

  const keys = Reflect.ownKeys(input);

  if (keys.length !== ENTRY_KEYS.length) invalid();

  const copy: Record<string, unknown> =
    Object.create(null);

  for (const key of ENTRY_KEYS) {
    const descriptor =
      Object.getOwnPropertyDescriptor(input, key);

    if (
      !descriptor ||
      !descriptor.enumerable ||
      !("value" in descriptor)
    ) invalid();

    copy[key] = descriptor.value;
  }

  const entry = copy as
    SkipperCampaignRecoveryJournalEntry;

  const identities = [
    entry.requestId,
    entry.campaignRequestId,
    entry.authorityGeneration,
    entry.registrationClaimId,
  ];

  for (const identity of identities) {
    if (
      typeof identity !== "string" ||
      identity.length !== 36 ||
      !UUID.test(identity)
    ) invalid();
  }

  if (
    new Set(identities).size !== identities.length
  ) invalid();

  if (
    typeof entry.memberId !== "number" ||
    !Number.isSafeInteger(entry.memberId) ||
    entry.memberId <= 0
  ) invalid();

  if (
    !validAdministratorId(
      entry.originalAdministratorId
    ) ||
    !validAdministratorId(
      entry.recoveryAdministratorId
    )
  ) invalid();

  if (
    typeof entry.reservationId !== "string" ||
    entry.reservationId !==
      reservationIdForMember(entry.memberId)
  ) invalid();

  if (
    typeof entry.evidenceDigest !== "string" ||
    entry.evidenceDigest.length !== 64 ||
    !DIGEST.test(entry.evidenceDigest)
  ) invalid();

  return Object.freeze(entry);
}

/**
 * Internal campaign recovery journal primitive.
 *
 * The caller must establish administrative authority,
 * execution quiescence, locked historical evidence,
 * and exactly one successful queue correction within
 * the same active transaction.
 *
 * This function does not independently establish
 * authorization, evidence provenance, transaction
 * ownership, or mutation eligibility.
 *
 * No independent database connection, commit,
 * transmission, retry, or ownership release.
 */
export async function insertSkipperCampaignRecoveryJournal(
  transaction: RecoveryTransaction,
  suppliedEntry: SkipperCampaignRecoveryJournalEntry,
  signal?: AbortSignal
): Promise<void> {
  signal?.throwIfAborted();

  const entry = normalizeEntry(suppliedEntry);

  signal?.throwIfAborted();

  const [result] = await transaction.execute(sql`
    INSERT INTO skipper_campaign_recovery_journal (
      requestId,
      campaignRequestId,
      authorityGeneration,
      registrationClaimId,
      reservationId,
      memberId,
      originalAdministratorId,
      recoveryAdministratorId,
      evidenceDigest,
      evidenceProjectionVersion,
      policyVersion,
      previousQueueStatus,
      resultingQueueStatus,
      decision,
      reasonCode,
      affectedRows,
      createdAt
    ) VALUES (
      ${entry.requestId},
      ${entry.campaignRequestId},
      ${entry.authorityGeneration},
      ${entry.registrationClaimId},
      ${entry.reservationId},
      ${entry.memberId},
      ${entry.originalAdministratorId},
      ${entry.recoveryAdministratorId},
      ${entry.evidenceDigest},
      1,
      1,
      'review',
      'sent',
      'campaign_registration_corrected',
      'CONFIRMED_CAMPAIGN_QUEUE_CORRECTED',
      1,
      UTC_TIMESTAMP()
    )
  `);

  signal?.throwIfAborted();

  const affectedRows = (
    result as unknown as {
      affectedRows?: unknown;
    }
  )?.affectedRows;

  if (affectedRows !== 1) {
    throw new Error(
      "SKIPPER campaign recovery journal insertion failed."
    );
  }
}
