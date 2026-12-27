import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";

import {
  withSkipperCommercialDb,
} from "./skipper-commercial-db";

import {
  campaignRegistrationEnabled,
} from "./skipper-campaign-registration-claim";

import {
  getSkipperGoogleConfig,
} from "./skipper-google-config";

import {
  normalizeCorrespondenceAddress,
} from "./skipper-correspondence-identity";

import {
  inspectLockedSkipperCampaignIncomingExecutionFence,
} from "./skipper-campaign-incoming-execution-fence";

import {
  inspectLockedSkipperCampaignIncomingScope,
} from "./skipper-campaign-incoming-scope";

import {
  normalizeSkipperCampaignIncomingScanCheckpoint,
  deriveSkipperCampaignIncomingScanContinuation,
  type CampaignIncomingScanCheckpoint,
  type CampaignIncomingScanContinuation,
} from "./skipper-campaign-incoming-scan-checkpoint-policy";

const DEADLINE_MS = 10000;

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

const FLAGS = [
  "SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED",
  "SKIPPER_CORRESPONDENCE_SYNC_ENABLED",
  "SKIPPER_CAMPAIGN_THREAD_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_HEADER_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_CONTENT_GATEWAY_ENABLED",
  "SKIPPER_INCOMING_MESSAGE_OWNERSHIP_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_PERSISTENCE_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_COORDINATION_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_DISCOVERY_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_THREAD_PROCESSING_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_SCAN_CHECKPOINT_ENABLED",
] as const;

const RESTRICTED = {
  mailboxReadAuthorized: false,
  persistenceAuthorized: false,
  replyAuthorized: false,
  notificationAuthorized: false,
  transmissionAuthorized: false,
  ownershipReleaseAllowed: false,
  automaticRetryAllowed: false,
} as const;

type Transaction = Parameters<
  typeof inspectLockedSkipperCampaignIncomingScope
>[0];

type StableCheckpoint = Omit<
  CampaignIncomingScanCheckpoint,
  "scanStartedAtUs" |
  "scanCompletedAtUs" |
  "updatedAtUs"
>;

type ClaimEvidence =
  | Readonly<{
      status: "none";
    }>
  | Readonly<{
      status: "claimed";
      checkpoint: CampaignIncomingScanCheckpoint;
      continuation: CampaignIncomingScanContinuation;
      expiresAt: number;
    }>;

export type CampaignIncomingScanClaimReceipt =
  | Readonly<{
      status: "disabled";
      campaignRunId: string;
      commitConfirmed: false;
    } & typeof RESTRICTED>
  | Readonly<{
      status: "none";
      campaignRunId: string;
      commitConfirmed: true;
    } & typeof RESTRICTED>
  | Readonly<{
      status: "claimed";
      campaignRunId: string;
      checkpoint: CampaignIncomingScanCheckpoint;
      continuation: CampaignIncomingScanContinuation;
      commitConfirmed: true;
    } & typeof RESTRICTED>;

function enabled(): boolean {
  return (
    campaignRegistrationEnabled() &&
    FLAGS.every(flag =>
      process.env[flag] === "true"
    )
  );
}

function configuration() {
  const config = getSkipperGoogleConfig();

  return Object.freeze({
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    agentId: config.agentId,
    mailbox: config.mailbox.trim().toLowerCase(),
    redirectUri: config.redirectUri,
    scopes: JSON.stringify(config.scopes),
  });
}

function sameConfiguration(
  a: ReturnType<typeof configuration>,
  b: ReturnType<typeof configuration>
): boolean {
  return (
    a.clientId === b.clientId &&
    a.clientSecret === b.clientSecret &&
    a.agentId === b.agentId &&
    a.mailbox === b.mailbox &&
    a.redirectUri === b.redirectUri &&
    a.scopes === b.scopes
  );
}

function denied(value: {
  replyAuthorized: boolean;
  notificationAuthorized: boolean;
  transmissionAuthorized: boolean;
  ownershipReleaseAllowed: boolean;
}): boolean {
  return (
    value.replyAuthorized === false &&
    value.notificationAuthorized === false &&
    value.transmissionAuthorized === false &&
    value.ownershipReleaseAllowed === false
  );
}

function reject(): never {
  throw new Error(
    "CAMPAIGN_INCOMING_SCAN_CLAIM_UNCONFIRMED"
  );
}

function affectedOne(result: unknown): boolean {
  if (!Array.isArray(result)) return false;

  const header = result[0];

  if (!header || typeof header !== "object") {
    return false;
  }

  const descriptor =
    Object.getOwnPropertyDescriptor(
      header, "affectedRows"
    );

  return (
    !!descriptor &&
    Object.prototype.hasOwnProperty.call(
      descriptor, "value"
    ) &&
    descriptor.value === 1
  );
}

function resultRows(result: unknown): unknown[] {
  const rows = Array.isArray(result)
    ? result[0]
    : null;

  if (!Array.isArray(rows)) return reject();

  return rows;
}

function stableFields(
  checkpoint: CampaignIncomingScanCheckpoint
): StableCheckpoint {
  const {
    scanStartedAtUs,
    scanCompletedAtUs,
    updatedAtUs,
    ...fields
  } = checkpoint;

  return fields;
}

function exactFields(
  actual: CampaignIncomingScanCheckpoint,
  expected: StableCheckpoint
): boolean {
  const fields = stableFields(actual);

  return (
    Object.keys(fields).length ===
      Object.keys(expected).length &&
    Object.entries(expected).every(
      ([key, value]) =>
        Object.is(
          fields[key as keyof StableCheckpoint],
          value
        )
    )
  );
}

async function readLockedCheckpoint(
  transaction: Transaction,
  campaignRequestId: string,
  authorityGeneration: string,
  signal: AbortSignal
): Promise<CampaignIncomingScanCheckpoint | null> {
  signal.throwIfAborted();

  const result = await transaction.execute(sql`
    SELECT
      campaignRequestId,
      authorityGeneration,
      scanId,
      mailboxKey,
      agentId,
      authorizedBy,
      scanState,
      checkpointVersion,
      lastRunId,
      activeRunId,
      conversationAfterReservationId,
      continuationReservationId,
      continuationThreadId,
      afterProviderMessageId,
      afterInternalDateMs,
      attemptReservationId,
      attemptThreadId,
      completedThreadCount,
      examinedCount,
      excludedCount,
      contentNotConfirmedCount,
      persistedCount,
      outcomeCode,

      CAST(
        TIMESTAMPDIFF(
          MICROSECOND,
          '1970-01-01 00:00:00',
          scanStartedAt
        ) AS CHAR
      ) AS scanStartedAtUs,

      CAST(
        TIMESTAMPDIFF(
          MICROSECOND,
          '1970-01-01 00:00:00',
          scanCompletedAt
        ) AS CHAR
      ) AS scanCompletedAtUs,

      CAST(
        TIMESTAMPDIFF(
          MICROSECOND,
          '1970-01-01 00:00:00',
          updatedAt
        ) AS CHAR
      ) AS updatedAtUs

    FROM skipper_campaign_incoming_scan_checkpoints

    WHERE campaignRequestId = ${campaignRequestId}
      AND authorityGeneration = ${authorityGeneration}

    LIMIT 2
    FOR UPDATE
  `);

  signal.throwIfAborted();

  const rows = resultRows(result);

  if (rows.length === 0) return null;
  if (rows.length !== 1) return reject();

  const checkpoint =
    normalizeSkipperCampaignIncomingScanCheckpoint(
      rows[0]
    );

  if (
    !checkpoint ||
    checkpoint.campaignRequestId !== campaignRequestId ||
    checkpoint.authorityGeneration !== authorityGeneration
  ) return reject();

  return checkpoint;
}

/**
 * Claim one incoming scan checkpoint under persistent
 * scheduler ownership and a freshly locked campaign scope.
 *
 * New scans may be created.
 * Ready checkpoints may be resumed by a different run.
 * Completed checkpoints may begin a fresh scan.
 *
 * Running and review checkpoints are never reset.
 *
 * No provider access, correspondence persistence,
 * replies, notifications or ownership release.
 */
export async function claimSkipperCampaignIncomingScan(
  runId: string,
  parentSignal?: AbortSignal
): Promise<CampaignIncomingScanClaimReceipt> {
  parentSignal?.throwIfAborted();

  if (
    typeof runId !== "string" ||
    !UUID.test(runId)
  ) return reject();

  if (!enabled()) {
    return Object.freeze({
      status: "disabled" as const,
      campaignRunId: runId,
      commitConfirmed: false as const,
      ...RESTRICTED,
    });
  }

  try {
    const adminUsername =
      (process.env.ADMIN_USERNAME ?? "").trim();

    if (!adminUsername) return reject();

    const config = configuration();

    if (
      normalizeCorrespondenceAddress(config.mailbox)
        !== config.mailbox ||
      !/^[A-Za-z0-9_.:-]{1,191}$/.test(config.agentId)
    ) return reject();

    const mailboxKey = createHash("sha256")
      .update(config.mailbox, "utf8")
      .digest("hex");

    const deadline = AbortSignal.timeout(DEADLINE_MS);

    const signal = parentSignal
      ? AbortSignal.any([parentSignal, deadline])
      : deadline;

    function assertCurrent(): void {
      signal.throwIfAborted();

      if (
        !enabled() ||
        (process.env.ADMIN_USERNAME ?? "").trim()
          !== adminUsername ||
        !sameConfiguration(configuration(), config)
      ) reject();
    }

    const observed: {
      evidence?: ClaimEvidence;
    } = {};

    assertCurrent();

    const committed = await withSkipperCommercialDb(
      db => db.transaction(async transaction => {
        assertCurrent();

        // Establish scheduler ownership even if no
        // active campaign ultimately exists.
        const fence =
          await inspectLockedSkipperCampaignIncomingExecutionFence(
            transaction,
            runId,
            "incoming_sync",
            signal
          );

        assertCurrent();

        if (
          !fence ||
          !Object.isFrozen(fence) ||
          fence.runId !== runId ||
          fence.stage !== "incoming_sync" ||
          fence.ownershipVerified !== true ||
          fence.schedulerLockedInTransaction !== true ||
          fence.incomingReadAuthorized !== false ||
          fence.recoveryAuthorized !== false ||
          fence.commitConfirmed !== false ||
          !denied(fence)
        ) return reject();

        const scope =
          await inspectLockedSkipperCampaignIncomingScope(
            transaction,
            runId,
            "incoming_sync",
            signal
          );

        assertCurrent();

        if (
          !scope ||
          !Object.isFrozen(scope) ||
          scope.status === "disabled"
        ) return reject();

        // Unresolved checkpoints from any campaign
        // prevent automatic acquisition.
        const holds = await transaction.execute(sql`
          SELECT 1 AS blocked

          FROM skipper_campaign_incoming_scan_checkpoints

          WHERE scanState IN ('running', 'review')

          LIMIT 1
          FOR UPDATE
        `);

        assertCurrent();

        if (resultRows(holds).length !== 0) {
          return reject();
        }

        if (scope.status === "none") {
          const evidence: ClaimEvidence =
            Object.freeze({
              status: "none" as const,
            });

          observed.evidence = evidence;

          return evidence;
        }

        if (
          scope.status !== "selected" ||
          scope.stage !== "incoming_sync" ||
          scope.campaignRunId !== runId ||
          !UUID.test(scope.campaignRequestId) ||
          !UUID.test(scope.authorityGeneration) ||
          new Set([
            runId,
            scope.campaignRequestId,
            scope.authorityGeneration,
          ]).size !== 3 ||
          !Number.isSafeInteger(scope.authorizedBy) ||
          scope.authorizedBy <= 0 ||
          scope.authorizedBy > 2147483647 ||
          scope.scopeVerified !== true ||
          scope.schedulerLockedInTransaction !== true ||
          scope.incomingReadAuthorized !== false ||
          scope.commitConfirmed !== false ||
          !denied(scope) ||
          !Number.isSafeInteger(scope.authorizedAfter) ||
          scope.authorizedAfter <= 0 ||
          !Number.isSafeInteger(scope.expiresAt) ||
          scope.expiresAt <= scope.authorizedAfter
        ) return reject();

        function assertScopeCurrent(): void {
          assertCurrent();

          const now = Math.floor(Date.now() / 1000);

          if (
            scope.status !== "selected" ||
            scope.authorizedAfter > now ||
            scope.expiresAt <= now
          ) reject();
        }

        assertScopeCurrent();

        const previous = await readLockedCheckpoint(
          transaction,
          scope.campaignRequestId,
          scope.authorityGeneration,
          signal
        );

        assertScopeCurrent();

        if (
          previous &&
          (
            (
              previous.scanState !== "ready" &&
              previous.scanState !== "complete"
            ) ||
            previous.activeRunId !== null ||
            previous.lastRunId === runId ||
            previous.mailboxKey !== mailboxKey ||
            previous.agentId !== config.agentId ||
            previous.authorizedBy !== scope.authorizedBy ||
            previous.contentNotConfirmedCount !== 0 ||
            previous.attemptReservationId !== null ||
            previous.attemptThreadId !== null ||
            previous.checkpointVersion >=
              Number.MAX_SAFE_INTEGER
          )
        ) return reject();

        const resuming =
          previous?.scanState === "ready";

        const scanId =
          resuming && previous
            ? previous.scanId
            : randomUUID();

        if (
          !UUID.test(scanId) ||
          new Set([
            scanId,
            runId,
            scope.campaignRequestId,
            scope.authorityGeneration,
          ]).size !== 4 ||
          (
            previous &&
            !resuming &&
            scanId === previous.scanId
          )
        ) return reject();

        const version =
          previous
            ? previous.checkpointVersion + 1
            : 1;

        const expected: StableCheckpoint =
          resuming && previous
            ? {
                ...stableFields(previous),
                scanState: "running",
                checkpointVersion: version,
                lastRunId: runId,
                activeRunId: runId,
                outcomeCode: null,
              }
            : {
                campaignRequestId:
                  scope.campaignRequestId,
                authorityGeneration:
                  scope.authorityGeneration,
                scanId,
                mailboxKey,
                agentId: config.agentId,
                authorizedBy: scope.authorizedBy,
                scanState: "running",
                checkpointVersion: version,
                lastRunId: runId,
                activeRunId: runId,
                conversationAfterReservationId: null,
                continuationReservationId: null,
                continuationThreadId: null,
                afterProviderMessageId: null,
                afterInternalDateMs: null,
                attemptReservationId: null,
                attemptThreadId: null,
                completedThreadCount: 0,
                examinedCount: 0,
                excludedCount: 0,
                contentNotConfirmedCount: 0,
                persistedCount: 0,
                outcomeCode: null,
              };

        assertScopeCurrent();

        let mutation: unknown;

        if (!previous) {
          mutation = await transaction.execute(sql`
            INSERT INTO skipper_campaign_incoming_scan_checkpoints (
              campaignRequestId,
              authorityGeneration,
              scanId,
              mailboxKey,
              agentId,
              authorizedBy,
              scanState,
              checkpointVersion,
              lastRunId,
              activeRunId,
              scanStartedAt,
              updatedAt
            )
            VALUES (
              ${expected.campaignRequestId},
              ${expected.authorityGeneration},
              ${scanId},
              ${mailboxKey},
              ${config.agentId},
              ${expected.authorizedBy},
              'running',
              1,
              ${runId},
              ${runId},
              UTC_TIMESTAMP(6),
              UTC_TIMESTAMP(6)
            )
          `);

        } else if (resuming) {
          mutation = await transaction.execute(sql`
            UPDATE skipper_campaign_incoming_scan_checkpoints

            SET scanState = 'running',
                checkpointVersion = ${version},
                lastRunId = ${runId},
                activeRunId = ${runId},
                outcomeCode = NULL,
                updatedAt = UTC_TIMESTAMP(6)

            WHERE campaignRequestId =
                ${scope.campaignRequestId}
              AND authorityGeneration =
                ${scope.authorityGeneration}
              AND scanId = ${previous.scanId}
              AND checkpointVersion =
                ${previous.checkpointVersion}
              AND lastRunId = ${previous.lastRunId}
              AND mailboxKey = ${mailboxKey}
              AND agentId = ${config.agentId}
              AND authorizedBy = ${scope.authorizedBy}
              AND scanState = 'ready'
              AND activeRunId IS NULL
              AND attemptReservationId IS NULL
              AND attemptThreadId IS NULL
              AND contentNotConfirmedCount = 0
          `);

        } else {
          mutation = await transaction.execute(sql`
            UPDATE skipper_campaign_incoming_scan_checkpoints

            SET scanId = ${scanId},
                scanState = 'running',
                checkpointVersion = ${version},
                lastRunId = ${runId},
                activeRunId = ${runId},
                conversationAfterReservationId = NULL,
                continuationReservationId = NULL,
                continuationThreadId = NULL,
                afterProviderMessageId = NULL,
                afterInternalDateMs = NULL,
                attemptReservationId = NULL,
                attemptThreadId = NULL,
                completedThreadCount = 0,
                examinedCount = 0,
                excludedCount = 0,
                contentNotConfirmedCount = 0,
                persistedCount = 0,
                outcomeCode = NULL,
                scanStartedAt = UTC_TIMESTAMP(6),
                scanCompletedAt = NULL,
                updatedAt = UTC_TIMESTAMP(6)

            WHERE campaignRequestId =
                ${scope.campaignRequestId}
              AND authorityGeneration =
                ${scope.authorityGeneration}
              AND scanId = ${previous.scanId}
              AND checkpointVersion =
                ${previous.checkpointVersion}
              AND lastRunId = ${previous.lastRunId}
              AND mailboxKey = ${mailboxKey}
              AND agentId = ${config.agentId}
              AND authorizedBy = ${scope.authorizedBy}
              AND scanState = 'complete'
              AND activeRunId IS NULL
              AND attemptReservationId IS NULL
              AND attemptThreadId IS NULL
              AND contentNotConfirmedCount = 0
          `);
        }

        assertScopeCurrent();

        if (!affectedOne(mutation)) return reject();

        const confirmed = await readLockedCheckpoint(
          transaction,
          scope.campaignRequestId,
          scope.authorityGeneration,
          signal
        );

        assertScopeCurrent();

        if (
          !confirmed ||
          !exactFields(confirmed, expected) ||
          confirmed.scanCompletedAtUs !== null ||
          (
            previous &&
            confirmed.updatedAtUs < previous.updatedAtUs
          ) ||
          (
            resuming &&
            previous &&
            confirmed.scanStartedAtUs !==
              previous.scanStartedAtUs
          ) ||
          (
            !resuming &&
            previous &&
            confirmed.scanStartedAtUs <
              previous.updatedAtUs
          )
        ) return reject();

        const continuation =
          deriveSkipperCampaignIncomingScanContinuation(
            confirmed,
            runId
          );

        if (
          !continuation ||
          !Object.isFrozen(continuation) ||
          continuation.scanId !== scanId ||
          continuation.checkpointVersion !== version ||
          continuation.campaignRunId !== runId ||
          continuation.continuationOnly !== true ||
          continuation.commitConfirmed !== false ||
          continuation.mailboxReadAuthorized !== false ||
          continuation.persistenceAuthorized !== false ||
          continuation.automaticRetryAllowed !== false ||
          !denied(continuation)
        ) return reject();

        const evidence: ClaimEvidence = Object.freeze({
          status: "claimed" as const,
          checkpoint: confirmed,
          continuation,
          expiresAt: scope.expiresAt,
        });

        assertScopeCurrent();

        observed.evidence = evidence;

        return evidence;
      }),
      signal
    );

    assertCurrent();

    if (
      !observed.evidence ||
      committed !== observed.evidence
    ) return reject();

    if (committed.status === "none") {
      return Object.freeze({
        status: "none" as const,
        campaignRunId: runId,
        commitConfirmed: true as const,
        ...RESTRICTED,
      });
    }

    if (
      committed.expiresAt <=
        Math.floor(Date.now() / 1000)
    ) return reject();

    return Object.freeze({
      status: "claimed" as const,
      campaignRunId: runId,
      checkpoint: committed.checkpoint,
      continuation: committed.continuation,
      commitConfirmed: true as const,
      ...RESTRICTED,
    });

  } catch {
    // A successful database commit may already exist.
    // Never reacquire or reset an uncertain checkpoint.
    return reject();
  }
}
