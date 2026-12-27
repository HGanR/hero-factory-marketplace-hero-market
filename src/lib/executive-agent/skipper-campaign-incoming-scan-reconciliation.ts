import "server-only";

import { sql } from "drizzle-orm";

import type {
  inspectLockedSkipperCampaignAttemptReconciliation,
} from "./skipper-campaign-attempt-reconciliation";

type SchedulerTransaction = Parameters<
  typeof inspectLockedSkipperCampaignAttemptReconciliation
>[0];

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

const RESTRICTED = {
  mailboxReadAuthorized: false,
  persistenceAuthorized: false,
  replyAuthorized: false,
  notificationAuthorized: false,
  transmissionAuthorized: false,
  recoveryAuthorized: false,
  ownershipReleaseAllowed: false,
  automaticRetryAllowed: false,
} as const;

export type CampaignIncomingScanReconciliation =
  Readonly<{
    runId: string;
    ownershipVerified: true;
    schedulerLockedInTransaction: true;
    unresolvedScansPresent: boolean;
    currentRunReadyPresent: boolean;
    reconciliationEvidenceOnly: true;
    commitConfirmed: false;
  } & typeof RESTRICTED>;

function reject(): never {
  throw new Error(
    "CAMPAIGN_INCOMING_SCAN_RECONCILIATION_UNAVAILABLE"
  );
}

function dataValue(
  input: unknown,
  key: string
): unknown {
  if (
    !input ||
    typeof input !== "object"
  ) return reject();

  const descriptor =
    Object.getOwnPropertyDescriptor(
      input,
      key
    );

  if (
    !descriptor ||
    !Object.prototype.hasOwnProperty.call(
      descriptor,
      "value"
    )
  ) return reject();

  return descriptor.value;
}

function exactRow(
  input: unknown,
  keys: readonly string[]
): boolean {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) return false;

  const actual = Reflect.ownKeys(input);

  return (
    actual.length === keys.length &&
    keys.every(key => {
      const descriptor =
        Object.getOwnPropertyDescriptor(
          input,
          key
        );

      return (
        !!descriptor &&
        descriptor.enumerable &&
        Object.prototype.hasOwnProperty.call(
          descriptor,
          "value"
        )
      );
    })
  );
}

function rowsFrom(
  result: unknown,
  maximum: number
): unknown[] {
  if (!Array.isArray(result)) {
    return reject();
  }

  const rows = dataValue(result, "0");

  if (
    !Array.isArray(rows) ||
    rows.length > maximum
  ) return reject();

  for (let index = 0; index < rows.length; index++) {
    dataValue(rows, String(index));
  }

  return rows;
}

function blockedFrom(result: unknown): boolean {
  const rows = rowsFrom(result, 1);

  if (rows.length === 0) return false;

  const row = dataValue(rows, "0");

  if (!exactRow(row, ["blocked"])) {
    return reject();
  }

  const blocked = dataValue(row, "blocked");

  if (blocked !== 1 && blocked !== "1") {
    return reject();
  }

  return true;
}

/**
 * Inspect durable incoming campaign checkpoints
 * under the caller's persistent scheduler lock.
 *
 * This guard is deliberately independent of campaign
 * execution flags. Disabled functionality cannot
 * conceal previously unresolved work.
 *
 * Running and review checkpoints block automatic
 * acquisition, stage advancement and ownership release.
 *
 * A safely recorded ready checkpoint is not an
 * unresolved attempt. It can permit deferred release
 * but must not be mistaken for a completed scan.
 *
 * Missing schema, malformed evidence or an unavailable
 * database must fail closed.
 *
 * No independent transaction, mutation, provider
 * access, recovery authority or ownership release.
 */
export async function
inspectLockedSkipperCampaignIncomingScanReconciliation(
  transaction: SchedulerTransaction,
  runId: string,
  signal?: AbortSignal
): Promise<CampaignIncomingScanReconciliation> {
  signal?.throwIfAborted();

  if (
    typeof runId !== "string" ||
    !UUID.test(runId)
  ) return reject();

  const owners =
    await transaction.execute(sql`
      SELECT
        lockId,
        ownerId

      FROM skipper_commercial_scheduler_lock

      WHERE lockId = 'skipper-commercial'

        AND BINARY ownerId = BINARY ${runId}

        AND acquiredAt IS NOT NULL

        AND acquiredAt <= UTC_TIMESTAMP()

      LIMIT 2
      FOR UPDATE
    `);

  signal?.throwIfAborted();

  const ownerRows = rowsFrom(owners, 2);

  if (ownerRows.length !== 1) {
    return reject();
  }

  const owner = dataValue(ownerRows, "0");

  if (
    !exactRow(owner, ["lockId", "ownerId"]) ||
    dataValue(owner, "lockId") !==
      "skipper-commercial" ||
    dataValue(owner, "ownerId") !== runId
  ) return reject();

  // Inspect globally, not merely the current campaign
  // or currently active authority generation.
  const unresolved =
    await transaction.execute(sql`
      SELECT 1 AS blocked

      FROM skipper_campaign_incoming_scan_checkpoints

      WHERE scanState IN ('running', 'review')

        OR scanState IS NULL

        OR scanState NOT IN (
          'running',
          'review',
          'ready',
          'complete'
        )

        OR activeRunId IS NOT NULL

        OR attemptReservationId IS NOT NULL

        OR attemptThreadId IS NOT NULL

        OR contentNotConfirmedCount IS NULL

        OR contentNotConfirmedCount <> 0

        OR (
          scanState = 'complete'
          AND (
            scanCompletedAt IS NULL
            OR continuationReservationId IS NOT NULL
            OR continuationThreadId IS NOT NULL
            OR afterProviderMessageId IS NOT NULL
            OR afterInternalDateMs IS NOT NULL
          )
        )

        OR (
          scanState = 'ready'
          AND scanCompletedAt IS NOT NULL
        )

      LIMIT 1
      FOR UPDATE
    `);

  signal?.throwIfAborted();

  const unresolvedScansPresent =
    blockedFrom(unresolved);

  // Ready is safe to defer, but this specific run
  // must not advance as successfully complete.
  const ready =
    await transaction.execute(sql`
      SELECT 1 AS blocked

      FROM skipper_campaign_incoming_scan_checkpoints

      WHERE BINARY lastRunId = BINARY ${runId}

        AND scanState = 'ready'

      LIMIT 1
      FOR UPDATE
    `);

  signal?.throwIfAborted();

  const currentRunReadyPresent =
    blockedFrom(ready);

  return Object.freeze({
    runId,
    ownershipVerified: true as const,
    schedulerLockedInTransaction: true as const,
    unresolvedScansPresent,
    currentRunReadyPresent,
    reconciliationEvidenceOnly: true as const,
    commitConfirmed: false as const,
    ...RESTRICTED,
  });
}
