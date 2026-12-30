
import {
  captureCampaignDatabaseBinding,
  campaignDatabaseBindingIsCurrent,
} from "./skipper-campaign-database-binding";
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
  inspectLockedSkipperCampaignConversationThreads,
} from "./skipper-campaign-conversation-threads";

import type {
  CommittedCampaignConversationSelection,
} from "./skipper-campaign-conversation-selection";

import {
  planSkipperCampaignIncomingScanProgress,
  planSkipperCampaignIncomingSuppressionProgress,
} from "./skipper-campaign-incoming-scan-progress-policy";

import {
  inspectLockedSkipperCampaignIncomingScanPersistenceEvidence,
} from "./skipper-campaign-incoming-scan-persistence-evidence";

import {
  screenLockedSkipperCampaignIncomingSuppression,
  assertLockedSkipperCampaignIncomingSuppressionCoverage,
} from "./skipper-campaign-incoming-suppression";

import type {
  CampaignIncomingThreadProcessingReceipt,
} from "./skipper-campaign-incoming-thread-processing";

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
  "SKIPPER_CAMPAIGN_INCOMING_SUPPRESSION_ENABLED",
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
      notificationsEnabled: boolean;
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
          const coverage=await assertLockedSkipperCampaignIncomingSuppressionCoverage(transaction,runId,scope,signal);
          assertCurrent();
          if (!coverage || !immutableDataRecord(coverage) || coverage.campaignRunId!==runId ||
              coverage.campaignRequestId!==null || coverage.suppressionCoverageVerified!==true ||
              coverage.commitConfirmed!==false || coverage.automaticRetryAllowed!==false || !denied(coverage)) return reject();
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

        // A notification-authorized scan must not acquire a fresh durable
        // checkpoint if its atomic notification path is disabled.
        if (typeof scope.notificationsEnabled !== "boolean" ||
            (scope.notificationsEnabled && process.env.SKIPPER_CAMPAIGN_EXECUTIVE_NOTIFICATION_ENABLED !== "true")) return reject();

        function assertScopeCurrent(): void {
          assertCurrent();

          const now = Math.floor(Date.now() / 1000);

          if (
            scope.status !== "selected" ||
            scope.authorizedAfter > now ||
            scope.expiresAt <= now ||
            (scope.notificationsEnabled && process.env.SKIPPER_CAMPAIGN_EXECUTIVE_NOTIFICATION_ENABLED !== "true")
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
          notificationsEnabled: scope.notificationsEnabled,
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
        Math.floor(Date.now() / 1000) ||
      (committed.notificationsEnabled && process.env.SKIPPER_CAMPAIGN_EXECUTIVE_NOTIFICATION_ENABLED !== "true")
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

const ATTEMPT_RESERVATION =
  /^skipper-[a-f0-9]{64}$/;

const ATTEMPT_PROVIDER_THREAD =
  /^[A-Za-z0-9_-]{1,191}$/;

type AttemptConversationCursor =
  CampaignIncomingScanContinuation["conversationCursor"];

type AttemptCandidateCursor =
  CampaignIncomingScanContinuation["candidateCursor"];

type AttemptEvidence = Readonly<{
  campaignRunId: string;
  checkpoint: CampaignIncomingScanCheckpoint;
  reservationId: string;
  providerThreadId: string;
  conversationCursor: AttemptConversationCursor;
  candidateCursor: AttemptCandidateCursor;
  attemptRecordedInTransaction: true;
  commitConfirmed: false;
  expiresAt: number;
} & typeof RESTRICTED>;

export type CampaignIncomingScanAttemptReceipt =
  Readonly<{
    status: "attempt_recorded";
    campaignRunId: string;
    checkpoint: CampaignIncomingScanCheckpoint;
    reservationId: string;
    providerThreadId: string;
    conversationCursor: AttemptConversationCursor;
    candidateCursor: AttemptCandidateCursor;
    attemptRecorded: true;
    commitConfirmed: true;
  } & typeof RESTRICTED>;

function attemptReject(): never {
  throw new Error(
    "CAMPAIGN_INCOMING_SCAN_ATTEMPT_UNCONFIRMED"
  );
}

function immutableDataRecord(
  value: unknown
): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    (
      Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null
    ) &&
    Object.isFrozen(value) &&
    Reflect.ownKeys(value).every(key => {
      const descriptor =
        Object.getOwnPropertyDescriptor(value, key);

      return (
        typeof key === "string" &&
        !!descriptor &&
        descriptor.enumerable === true &&
        Object.prototype.hasOwnProperty.call(
          descriptor, "value"
        )
      );
    })
  );
}

function immutableDataArray(
  value: unknown
): value is readonly unknown[] {
  if (
    !Array.isArray(value) ||
    !Object.isFrozen(value) ||
    Reflect.ownKeys(value).length !== value.length + 1
  ) return false;

  for (let index = 0; index < value.length; index++) {
    const descriptor =
      Object.getOwnPropertyDescriptor(
        value,
        String(index)
      );

    if (
      !descriptor ||
      descriptor.enumerable !== true ||
      !Object.prototype.hasOwnProperty.call(
        descriptor, "value"
      )
    ) return false;
  }

  return true;
}

function exactImmutableRecord(
  actual: unknown,
  expected: object
): boolean {
  if (!immutableDataRecord(actual)) return false;

  const keys = Reflect.ownKeys(expected);

  if (
    Reflect.ownKeys(actual).length !== keys.length
  ) return false;

  return keys.every(key => {
    const a =
      Object.getOwnPropertyDescriptor(actual, key);

    const b =
      Object.getOwnPropertyDescriptor(expected, key);

    return (
      !!a &&
      !!b &&
      a.enumerable === true &&
      b.enumerable === true &&
      Object.prototype.hasOwnProperty.call(a, "value") &&
      Object.prototype.hasOwnProperty.call(b, "value") &&
      Object.is(a.value, b.value)
    );
  });
}

function exactOptionalRecord(
  actual: unknown,
  expected: object | null
): boolean {
  return expected === null
    ? actual === null
    : exactImmutableRecord(actual, expected);
}

function exactScanContinuation(
  actual: CampaignIncomingScanContinuation,
  expected: CampaignIncomingScanContinuation
): boolean {
  if (
    !immutableDataRecord(actual) ||
    !exactOptionalRecord(
      actual.conversationCursor,
      expected.conversationCursor
    ) ||
    !exactOptionalRecord(
      actual.candidateCursor,
      expected.candidateCursor
    )
  ) return false;

  return exactImmutableRecord(actual, {
    ...expected,
    conversationCursor: actual.conversationCursor,
    candidateCursor: actual.candidateCursor,
  });
}

/**
 * Record the first eligible conversation attempt before
 * any provider-side correspondence processing.
 *
 * Requires the exact, currently owned scan checkpoint.
 * Reconstructs continuation from durable evidence.
 * Revalidates the conversation under database locks.
 *
 * An existing attempt marker is never overwritten.
 * A marker is not mailbox, persistence or send authority.
 * Unknown commit outcomes must retain reconciliation holds.
 */
export async function
markSkipperCampaignIncomingScanAttempt(
  claim: CampaignIncomingScanClaimReceipt,
  selection: CommittedCampaignConversationSelection,
  parentSignal?: AbortSignal
): Promise<CampaignIncomingScanAttemptReceipt> {
  parentSignal?.throwIfAborted();

  try {
    if (
      !enabled() ||
      !immutableDataRecord(claim) ||
      claim.status !== "claimed" ||
      claim.commitConfirmed !== true ||
      claim.mailboxReadAuthorized !== false ||
      claim.persistenceAuthorized !== false ||
      claim.automaticRetryAllowed !== false ||
      !denied(claim) ||
      typeof claim.campaignRunId !== "string" ||
      !UUID.test(claim.campaignRunId) ||
      !immutableDataRecord(claim.checkpoint) ||
      !immutableDataRecord(claim.continuation)
    ) return attemptReject();

    const runId = claim.campaignRunId;

    const claimedCheckpoint =
      normalizeSkipperCampaignIncomingScanCheckpoint(
        claim.checkpoint
      );

    if (
      !claimedCheckpoint ||
      !exactImmutableRecord(
        claim.checkpoint,
        claimedCheckpoint
      ) ||
      claimedCheckpoint.checkpointVersion >=
        Number.MAX_SAFE_INTEGER
    ) return attemptReject();

    const claimedContinuation =
      deriveSkipperCampaignIncomingScanContinuation(
        claimedCheckpoint,
        runId
      );

    if (
      !claimedContinuation ||
      !exactScanContinuation(
        claim.continuation,
        claimedContinuation
      ) ||
      !exactImmutableRecord(claim, {
        status: "claimed",
        campaignRunId: runId,
        checkpoint: claim.checkpoint,
        continuation: claim.continuation,
        commitConfirmed: true,
        ...RESTRICTED,
      })
    ) return attemptReject();

    if (
      !immutableDataRecord(selection) ||
      selection.campaignRunId !== runId ||
      selection.selectionOnly !== true ||
      selection.commitConfirmed !== true ||
      selection.mailboxReadAuthorized !== false ||
      !denied(selection) ||
      !immutableDataRecord(selection.page) ||
      selection.page.status !== "selected"
    ) return attemptReject();

    const selected = selection.page;

    if (
      !immutableDataRecord(selected.scope) ||
      !immutableDataArray(selected.threads) ||
      selected.threads.length < 1 ||
      selected.threads.length > 10 ||
      selected.mailboxReadAuthorized !== false ||
      selected.replyAuthorized !== false ||
      selected.notificationAuthorized !== false ||
      selected.transmissionAuthorized !== false
    ) return attemptReject();

    if (
      selected.scope.campaignRequestId !==
        claimedCheckpoint.campaignRequestId ||
      selected.scope.authorityGeneration !==
        claimedCheckpoint.authorityGeneration ||
      selected.scope.authorizedBy !==
        claimedCheckpoint.authorizedBy ||
      selected.scope.campaignRunId !== runId
    ) return attemptReject();

    const adminUsername =
      (process.env.ADMIN_USERNAME ?? "").trim();

    if (!adminUsername) return attemptReject();

    const config = configuration();

    if (
      normalizeCorrespondenceAddress(config.mailbox)
        !== config.mailbox ||
      !/^[A-Za-z0-9_.:-]{1,191}$/.test(config.agentId)
    ) return attemptReject();

    const mailboxKey = createHash("sha256")
      .update(config.mailbox, "utf8")
      .digest("hex");

    if (
      claimedCheckpoint.mailboxKey !== mailboxKey ||
      claimedCheckpoint.agentId !== config.agentId
    ) return attemptReject();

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
      ) attemptReject();
    }

    const observed: {
      evidence?: AttemptEvidence;
    } = {};

    assertCurrent();

    const committed = await withSkipperCommercialDb(
      db => db.transaction(async transaction => {
        assertCurrent();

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
          !immutableDataRecord(fence) ||
          fence.runId !== runId ||
          fence.stage !== "incoming_sync" ||
          fence.ownershipVerified !== true ||
          fence.schedulerLockedInTransaction !== true ||
          fence.incomingReadAuthorized !== false ||
          fence.recoveryAuthorized !== false ||
          fence.commitConfirmed !== false ||
          !denied(fence)
        ) return attemptReject();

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
          !immutableDataRecord(scope) ||
          scope.status !== "selected" ||
          scope.stage !== "incoming_sync" ||
          scope.campaignRunId !== runId ||
          scope.campaignRequestId !==
            claimedCheckpoint.campaignRequestId ||
          scope.authorityGeneration !==
            claimedCheckpoint.authorityGeneration ||
          scope.authorizedBy !==
            claimedCheckpoint.authorizedBy ||
          scope.scopeVerified !== true ||
          scope.schedulerLockedInTransaction !== true ||
          scope.incomingReadAuthorized !== false ||
          scope.commitConfirmed !== false ||
          !denied(scope) ||
          !Number.isSafeInteger(scope.authorizedAfter) ||
          scope.authorizedAfter <= 0 ||
          !Number.isSafeInteger(scope.expiresAt) ||
          scope.expiresAt <= scope.authorizedAfter ||
          !exactImmutableRecord(selected.scope, scope)
        ) return attemptReject();

        function assertScopeCurrent(): void {
          assertCurrent();

          const now = Math.floor(Date.now() / 1000);

          if (
            scope.status !== "selected" ||
            scope.authorizedAfter > now ||
            scope.expiresAt <= now
          ) attemptReject();
        }

        assertScopeCurrent();

        // Other unresolved scans must not coexist
        // with this execution attempt.
        const holds = await transaction.execute(sql`
          SELECT 1 AS blocked

          FROM skipper_campaign_incoming_scan_checkpoints

          WHERE scanState IN ('running', 'review')

            AND NOT (
              campaignRequestId =
                ${scope.campaignRequestId}

              AND authorityGeneration =
                ${scope.authorityGeneration}
            )

          LIMIT 1
          FOR UPDATE
        `);

        assertScopeCurrent();

        if (resultRows(holds).length !== 0) {
          return attemptReject();
        }

        const previous = await readLockedCheckpoint(
          transaction,
          scope.campaignRequestId,
          scope.authorityGeneration,
          signal
        );

        assertScopeCurrent();

        if (
          !previous ||
          !exactImmutableRecord(
            previous,
            claimedCheckpoint
          ) ||
          previous.scanState !== "running" ||
          previous.activeRunId !== runId ||
          previous.lastRunId !== runId ||
          previous.attemptReservationId !== null ||
          previous.attemptThreadId !== null ||
          previous.contentNotConfirmedCount !== 0 ||
          previous.checkpointVersion >=
            Number.MAX_SAFE_INTEGER
        ) return attemptReject();

        const continuation =
          deriveSkipperCampaignIncomingScanContinuation(
            previous,
            runId
          );

        if (
          !continuation ||
          !exactScanContinuation(
            claimedContinuation,
            continuation
          )
        ) return attemptReject();

        // Revalidate the bounded page under the same
        // transaction and the durable continuation.
        const fresh =
          await inspectLockedSkipperCampaignConversationThreads(
            transaction,
            runId,
            continuation.conversationCursor,
            signal
          );

        assertScopeCurrent();

        if (
          !fresh ||
          !immutableDataRecord(fresh) ||
          fresh.status !== "selected" ||
          !exactImmutableRecord(fresh.scope, scope) ||
          fresh.mailboxReadAuthorized !== false ||
          fresh.replyAuthorized !== false ||
          fresh.notificationAuthorized !== false ||
          fresh.transmissionAuthorized !== false ||
          !immutableDataArray(fresh.threads) ||
          fresh.threads.length < 1 ||
          fresh.threads.length > 10 ||
          fresh.threads.length !==
            selected.threads.length ||
          !exactOptionalRecord(
            selected.nextCursor,
            fresh.nextCursor
          )
        ) return attemptReject();

        let lastReservation =
          previous.conversationAfterReservationId ?? "";

        const providerThreads = new Set<string>();
        const memberIds = new Set<number>();

        for (
          let index = 0;
          index < fresh.threads.length;
          index++
        ) {
          const thread = fresh.threads[index];

          if (
            !immutableDataRecord(thread) ||
            !exactImmutableRecord(
              selected.threads[index],
              thread
            ) ||
            thread.campaignRequestId !==
              scope.campaignRequestId ||
            thread.authorityGeneration !==
              scope.authorityGeneration ||
            thread.authorizedBy !== scope.authorizedBy ||
            typeof thread.reservationId !== "string" ||
            !ATTEMPT_RESERVATION.test(
              thread.reservationId
            ) ||
            thread.reservationId <= lastReservation ||
            typeof thread.providerThreadId !== "string" ||
            !ATTEMPT_PROVIDER_THREAD.test(
              thread.providerThreadId
            ) ||
            !Number.isSafeInteger(thread.memberId) ||
            thread.memberId <= 0 ||
            memberIds.has(thread.memberId) ||
            providerThreads.has(thread.providerThreadId) ||
            !Number.isSafeInteger(
              thread.providerAcceptedAtMs
            ) ||
            thread.providerAcceptedAtMs <
              scope.authorizedAfter * 1000 ||
            thread.providerAcceptedAtMs >=
              scope.expiresAt * 1000 ||
            thread.providerAcceptedAtMs > Date.now()
          ) return attemptReject();

          lastReservation = thread.reservationId;

          memberIds.add(thread.memberId);
          providerThreads.add(thread.providerThreadId);
        }

        if (
          fresh.nextCursor !== null &&
          (
            !immutableDataRecord(fresh.nextCursor) ||
            fresh.threads.length !== 10 ||
            fresh.nextCursor.campaignRequestId !==
              scope.campaignRequestId ||
            fresh.nextCursor.authorityGeneration !==
              scope.authorityGeneration ||
            fresh.nextCursor.afterReservationId !==
              lastReservation
          )
        ) return attemptReject();

        // Never allow a caller-selected later target.
        const first = fresh.threads[0];

        const reservationId = first.reservationId;
        const providerThreadId = first.providerThreadId;

        if (
          previous.continuationReservationId !== null &&
          (
            previous.continuationReservationId !==
              reservationId ||
            previous.continuationThreadId !==
              providerThreadId
          )
        ) return attemptReject();

        const version =
          previous.checkpointVersion + 1;

        const expected: StableCheckpoint = {
          ...stableFields(previous),
          checkpointVersion: version,
          attemptReservationId: reservationId,
          attemptThreadId: providerThreadId,
        };

        assertScopeCurrent();

        const mutation = await transaction.execute(sql`
          UPDATE skipper_campaign_incoming_scan_checkpoints

          SET attemptReservationId = ${reservationId},
              attemptThreadId = ${providerThreadId},
              checkpointVersion = ${version},
              updatedAt = UTC_TIMESTAMP(6)

          WHERE campaignRequestId =
              ${scope.campaignRequestId}

            AND authorityGeneration =
              ${scope.authorityGeneration}

            AND scanId = ${previous.scanId}

            AND checkpointVersion =
              ${previous.checkpointVersion}

            AND activeRunId = ${runId}
            AND lastRunId = ${runId}

            AND mailboxKey = ${mailboxKey}

            AND agentId = ${config.agentId}

            AND authorizedBy = ${scope.authorizedBy}

            AND scanState = 'running'

            AND attemptReservationId IS NULL
            AND attemptThreadId IS NULL

            AND contentNotConfirmedCount = 0

            AND outcomeCode IS NULL
            AND scanCompletedAt IS NULL

            AND (
              conversationAfterReservationId IS NULL

              OR conversationAfterReservationId <
                ${reservationId}
            )

            AND (
              continuationReservationId IS NULL

              OR (
                continuationReservationId =
                  ${reservationId}

                AND continuationThreadId =
                  ${providerThreadId}
              )
            )
        `);

        assertScopeCurrent();

        if (!affectedOne(mutation)) {
          return attemptReject();
        }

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
          confirmed.scanStartedAtUs !==
            previous.scanStartedAtUs ||
          confirmed.scanCompletedAtUs !== null ||
          confirmed.updatedAtUs <
            previous.updatedAtUs
        ) return attemptReject();

        // A recorded attempt deliberately prevents
        // ordinary continuation reconstruction.
        if (
          deriveSkipperCampaignIncomingScanContinuation(
            confirmed,
            runId
          ) !== null
        ) return attemptReject();

        const evidence: AttemptEvidence =
          Object.freeze({
            campaignRunId: runId,
            checkpoint: confirmed,
            reservationId,
            providerThreadId,
            conversationCursor:
              continuation.conversationCursor,
            candidateCursor:
              continuation.candidateCursor,
            attemptRecordedInTransaction: true as const,
            commitConfirmed: false as const,
            expiresAt: scope.expiresAt,
            ...RESTRICTED,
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
      committed !== observed.evidence ||
      committed.expiresAt <=
        Math.floor(Date.now() / 1000)
    ) return attemptReject();

    return Object.freeze({
      status: "attempt_recorded" as const,
      campaignRunId: runId,
      checkpoint: committed.checkpoint,
      reservationId: committed.reservationId,
      providerThreadId: committed.providerThreadId,
      conversationCursor:
        committed.conversationCursor,
      candidateCursor:
        committed.candidateCursor,
      attemptRecorded: true as const,
      commitConfirmed: true as const,
      ...RESTRICTED,
    });

  } catch {
    // A commit may already exist. Never overwrite,
    // clear or retry an uncertain attempt.
    return attemptReject();
  }
}

type ProgressEvidence = Readonly<{
  status: "ready" | "review";
  campaignRunId: string;
  checkpoint: CampaignIncomingScanCheckpoint;

  examinedDelta: number;
  excludedDelta: number;
  contentNotConfirmedDelta: number;
  persistedDelta: 0 | 1;
  suppressionScreened: boolean;
  suppressionPersisted: boolean;

  persistedEvidenceVerified: true;
  progressRecordedInTransaction: true;

  scanCompleted: false;
  commitConfirmed: false;

  expiresAt: number;
} & typeof RESTRICTED>;

export type CampaignIncomingScanProgressReceipt =
  Readonly<{
    status: "ready" | "review";
    campaignRunId: string;
    checkpoint: CampaignIncomingScanCheckpoint;

    examinedDelta: number;
    excludedDelta: number;
    contentNotConfirmedDelta: number;
    persistedDelta: 0 | 1;
  suppressionScreened: boolean;
  suppressionPersisted: boolean;

    persistedEvidenceVerified: true;
    progressRecorded: true;

    scanCompleted: false;
    commitConfirmed: true;
  } & typeof RESTRICTED>;

function progressReject(): never {
  throw new Error(
    "CAMPAIGN_INCOMING_SCAN_PROGRESS_UNCONFIRMED"
  );
}

/**
 * Record one bounded conversation outcome.
 *
 * Revalidates scheduler ownership, current scope,
 * the exact attempt checkpoint, locked conversation
 * association and independent persistence evidence.
 *
 * Confirmed progress can clear a checkpoint attempt.
 * Unconfirmed content retains the attempt in review.
 *
 * No provider calls, independent message persistence,
 * scan completion, scheduler ownership release or retry.
 */
export async function
recordSkipperCampaignIncomingScanProgress(
  attempt: CampaignIncomingScanAttemptReceipt,
  selection: CommittedCampaignConversationSelection,
  processing: CampaignIncomingThreadProcessingReceipt,
  parentSignal?: AbortSignal
): Promise<CampaignIncomingScanProgressReceipt> {
  parentSignal?.throwIfAborted();

  try {
    if (!enabled()) return progressReject();

    const plan =
      planSkipperCampaignIncomingScanProgress(
        attempt,
        processing
      );

    if (
      !plan ||
      !immutableDataRecord(plan) ||
      plan.progressPlanOnly !== true ||
      plan.persistedEvidenceVerified !== false ||
      plan.commitConfirmed !== false ||
      plan.mailboxReadAuthorized !== false ||
      plan.persistenceAuthorized !== false ||
      plan.automaticRetryAllowed !== false ||
      !denied(plan) ||
      (
        plan.disposition !== "ready" &&
        plan.disposition !== "review"
      )
    ) return progressReject();

    const runId = plan.campaignRunId;

    const before = plan.before;
    const expected = plan.expected;

    if (
      !UUID.test(runId) ||
      !immutableDataRecord(before) ||
      !immutableDataRecord(expected) ||
      before.scanState !== "running" ||
      before.lastRunId !== runId ||
      before.activeRunId !== runId ||
      before.attemptReservationId === null ||
      before.attemptThreadId === null ||
      before.contentNotConfirmedCount !== 0 ||
      expected.scanState !== plan.disposition ||
      expected.scanId !== before.scanId ||
      expected.campaignRequestId !==
        before.campaignRequestId ||
      expected.authorityGeneration !==
        before.authorityGeneration ||
      expected.lastRunId !== runId ||
      expected.checkpointVersion !==
        before.checkpointVersion + 1 ||
      expected.scanCompletedAtUs !== null ||
      expected.scanStartedAtUs !== before.scanStartedAtUs ||
      (
        plan.persistedDelta !== 0 &&
        plan.persistedDelta !== 1
      )
    ) return progressReject();

    if (
      plan.disposition === "ready"
        ? (
            expected.activeRunId !== null ||
            expected.attemptReservationId !== null ||
            expected.attemptThreadId !== null ||
            expected.contentNotConfirmedCount !== 0 ||
            plan.contentNotConfirmedDelta !== 0
          )
        : (
            expected.activeRunId !== runId ||
            expected.attemptReservationId !==
              before.attemptReservationId ||
            expected.attemptThreadId !==
              before.attemptThreadId ||
            expected.contentNotConfirmedCount <= 0 ||
            plan.contentNotConfirmedDelta <= 0
          )
    ) return progressReject();

    if (
      !immutableDataRecord(selection) ||
      selection.campaignRunId !== runId ||
      selection.commitConfirmed !== true ||
      selection.selectionOnly !== true ||
      selection.mailboxReadAuthorized !== false ||
      !denied(selection) ||
      !immutableDataRecord(selection.page) ||
      selection.page.status !== "selected"
    ) return progressReject();

    const selected = selection.page;

    if (
      !immutableDataRecord(selected.scope) ||
      !immutableDataArray(selected.threads) ||
      selected.threads.length < 1 ||
      selected.threads.length > 10 ||
      selected.mailboxReadAuthorized !== false ||
      selected.replyAuthorized !== false ||
      selected.notificationAuthorized !== false ||
      selected.transmissionAuthorized !== false ||
      selected.scope.campaignRunId !== runId ||
      selected.scope.campaignRequestId !==
        before.campaignRequestId ||
      selected.scope.authorityGeneration !==
        before.authorityGeneration ||
      selected.scope.authorizedBy !== before.authorizedBy
    ) return progressReject();

    const adminUsername =
      (process.env.ADMIN_USERNAME ?? "").trim();

    if (!adminUsername) return progressReject();

    const config = configuration();
    const databaseUrl = captureCampaignDatabaseBinding();

    if (
      normalizeCorrespondenceAddress(config.mailbox)
        !== config.mailbox ||
      !/^[A-Za-z0-9_.:-]{1,191}$/.test(config.agentId)
    ) return progressReject();

    const mailboxKey = createHash("sha256")
      .update(config.mailbox, "utf8")
      .digest("hex");

    if (
      before.mailboxKey !== mailboxKey ||
      before.agentId !== config.agentId
    ) return progressReject();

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
        !sameConfiguration(configuration(), config) || !campaignDatabaseBindingIsCurrent(databaseUrl)
      ) progressReject();
    }

    const observed: {
      evidence?: ProgressEvidence;
    } = {};

    assertCurrent();

    const committed = await withSkipperCommercialDb(
      db => db.transaction(async transaction => {
        assertCurrent();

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
          !immutableDataRecord(fence) ||
          fence.runId !== runId ||
          fence.stage !== "incoming_sync" ||
          fence.ownershipVerified !== true ||
          fence.schedulerLockedInTransaction !== true ||
          fence.incomingReadAuthorized !== false ||
          fence.recoveryAuthorized !== false ||
          fence.commitConfirmed !== false ||
          !denied(fence)
        ) return progressReject();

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
          !immutableDataRecord(scope) ||
          scope.status !== "selected" ||
          scope.stage !== "incoming_sync" ||
          scope.campaignRunId !== runId ||
          scope.campaignRequestId !==
            before.campaignRequestId ||
          scope.authorityGeneration !==
            before.authorityGeneration ||
          scope.authorizedBy !== before.authorizedBy ||
          scope.scopeVerified !== true ||
          scope.schedulerLockedInTransaction !== true ||
          scope.incomingReadAuthorized !== false ||
          scope.commitConfirmed !== false ||
          !denied(scope) ||
          !Number.isSafeInteger(scope.authorizedAfter) ||
          scope.authorizedAfter <= 0 ||
          !Number.isSafeInteger(scope.expiresAt) ||
          scope.expiresAt <= scope.authorizedAfter ||
          !exactImmutableRecord(selected.scope, scope)
        ) return progressReject();

        function assertScopeCurrent(): void {
          assertCurrent();

          const now = Math.floor(Date.now() / 1000);

          if (
            scope.status !== "selected" ||
            scope.authorizedAfter > now ||
            scope.expiresAt <= now
          ) progressReject();
        }

        assertScopeCurrent();

        const holds = await transaction.execute(sql`
          SELECT 1 AS blocked

          FROM skipper_campaign_incoming_scan_checkpoints

          WHERE scanState IN ('running', 'review')

            AND NOT (
              campaignRequestId =
                ${scope.campaignRequestId}

              AND authorityGeneration =
                ${scope.authorityGeneration}
            )

          LIMIT 1
          FOR UPDATE
        `);

        assertScopeCurrent();

        if (resultRows(holds).length !== 0) {
          return progressReject();
        }

        const previous = await readLockedCheckpoint(
          transaction,
          scope.campaignRequestId,
          scope.authorityGeneration,
          signal
        );

        assertScopeCurrent();

        if (
          !previous ||
          !exactImmutableRecord(previous, before) ||
          previous.scanState !== "running" ||
          previous.activeRunId !== runId ||
          previous.lastRunId !== runId ||
          previous.attemptReservationId !==
            attempt.reservationId ||
          previous.attemptThreadId !==
            attempt.providerThreadId ||
          previous.contentNotConfirmedCount !== 0
        ) return progressReject();

        // The same conversation must remain eligible.
        // No fallback to a different conversation.
        const fresh =
          await inspectLockedSkipperCampaignConversationThreads(
            transaction,
            runId,
            attempt.conversationCursor,
            signal
          );

        assertScopeCurrent();

        if (
          !fresh ||
          !immutableDataRecord(fresh) ||
          fresh.status !== "selected" ||
          !exactImmutableRecord(fresh.scope, scope) ||
          fresh.mailboxReadAuthorized !== false ||
          fresh.replyAuthorized !== false ||
          fresh.notificationAuthorized !== false ||
          fresh.transmissionAuthorized !== false ||
          !immutableDataArray(fresh.threads) ||
          fresh.threads.length < 1 ||
          fresh.threads.length > 10 ||
          fresh.threads.length !== selected.threads.length ||
          !exactOptionalRecord(
            selected.nextCursor,
            fresh.nextCursor
          )
        ) return progressReject();

        let lastReservation =
          before.conversationAfterReservationId ?? "";

        const memberIds = new Set<number>();
        const providerThreads = new Set<string>();

        for (
          let index = 0;
          index < fresh.threads.length;
          index++
        ) {
          const candidate = fresh.threads[index];

          if (
            !immutableDataRecord(candidate) ||
            !exactImmutableRecord(
              selected.threads[index],
              candidate
            ) ||
            candidate.campaignRequestId !==
              scope.campaignRequestId ||
            candidate.authorityGeneration !==
              scope.authorityGeneration ||
            candidate.authorizedBy !== scope.authorizedBy ||
            typeof candidate.reservationId !== "string" ||
            !ATTEMPT_RESERVATION.test(
              candidate.reservationId
            ) ||
            candidate.reservationId <= lastReservation ||
            typeof candidate.providerThreadId !== "string" ||
            !ATTEMPT_PROVIDER_THREAD.test(
              candidate.providerThreadId
            ) ||
            !Number.isSafeInteger(candidate.memberId) ||
            candidate.memberId <= 0 ||
            memberIds.has(candidate.memberId) ||
            providerThreads.has(candidate.providerThreadId)
          ) return progressReject();

          lastReservation = candidate.reservationId;

          memberIds.add(candidate.memberId);
          providerThreads.add(candidate.providerThreadId);
        }

        if (
          fresh.nextCursor !== null &&
          (
            !immutableDataRecord(fresh.nextCursor) ||
            fresh.threads.length !== 10 ||
            fresh.nextCursor.campaignRequestId !==
              scope.campaignRequestId ||
            fresh.nextCursor.authorityGeneration !==
              scope.authorityGeneration ||
            fresh.nextCursor.afterReservationId !==
              lastReservation
          )
        ) return progressReject();

        const thread = fresh.threads[0];

        if (
          thread.reservationId !==
            previous.attemptReservationId ||
          thread.providerThreadId !==
            previous.attemptThreadId
        ) return progressReject();

        assertScopeCurrent();

        // Never trust the processor's persistence flag
        // without independently checking persisted rows
        // and exclusive message ownership.
        const persistence =
          await inspectLockedSkipperCampaignIncomingScanPersistenceEvidence(
            transaction,
            attempt,
            processing,
            scope,
            thread,
            signal
          );

        assertScopeCurrent();

        if (
          !persistence ||
          !immutableDataRecord(persistence) ||
          persistence.evidenceCheckedInTransaction !== true ||
          persistence.persistedEvidenceVerified !== true ||
          persistence.commitConfirmed !== false ||
          persistence.mailboxReadAuthorized !== false ||
          persistence.persistenceAuthorized !== false ||
          persistence.automaticRetryAllowed !== false ||
          !denied(persistence) ||
          persistence.campaignRunId !== runId ||
          persistence.campaignRequestId !==
            before.campaignRequestId ||
          persistence.authorityGeneration !==
            before.authorityGeneration ||
          persistence.scanId !== before.scanId ||
          persistence.checkpointVersion !==
            before.checkpointVersion ||
          persistence.reservationId !==
            before.attemptReservationId ||
          persistence.providerThreadId !==
            before.attemptThreadId ||
          persistence.persistedCount !==
            plan.persistedDelta ||
          persistence.persistedRecordId !==
            plan.persistedRecordId
        ) return progressReject();

        if (plan.persistedDelta === 0) {
          if (
            persistence.persistedRecordId !== null ||
            persistence.providerMessageId !== null ||
            persistence.receivedAtMs !== null
          ) return progressReject();

        } else {
          if (
            typeof persistence.providerMessageId !== "string" ||
            !ATTEMPT_PROVIDER_THREAD.test(
              persistence.providerMessageId
            ) ||
            typeof persistence.receivedAtMs !== "number" ||
            !Number.isSafeInteger(
              persistence.receivedAtMs
            ) ||
            persistence.receivedAtMs <=
              thread.providerAcceptedAtMs ||
            persistence.receivedAtMs > Date.now() ||
            persistence.receivedAtMs >=
              scope.expiresAt * 1000 ||
            (
              plan.persistedProviderMessageId !== null &&
              (
                persistence.providerMessageId !==
                  plan.persistedProviderMessageId ||

                persistence.receivedAtMs !==
                  plan.persistedReceivedAtMs
              )
            )
          ) return progressReject();
        }

        assertScopeCurrent();

        let suppressionScreened=false;
        let suppressionPersisted=false;
        if (plan.persistedDelta===1) {
          const screened=await screenLockedSkipperCampaignIncomingSuppression(
            transaction,scope,thread,persistence,config.mailbox,mailboxKey,config.agentId,signal
          );
          assertScopeCurrent();
          if (!screened || !immutableDataRecord(screened) ||
              screened.incomingId!==persistence.persistedRecordId || screened.memberId!==thread.memberId ||
              screened.campaignRunId!==runId || screened.screeningRecordedInTransaction!==true ||
              typeof screened.suppressionPersisted!=="boolean" || screened.commitConfirmed!==false ||
              screened.automaticRetryAllowed!==false || !denied(screened)) return progressReject();
          suppressionScreened=true;
          suppressionPersisted=screened.suppressionPersisted;
        }
        const adjusted=planSkipperCampaignIncomingSuppressionProgress(plan,suppressionPersisted);
        if (!adjusted || !immutableDataRecord(adjusted)) return progressReject();

        // Advance only the exactly verified attempt. Suppression and this
        // advancement commit atomically. Review retains its run and marker.
        const mutation = await transaction.execute(sql`
          UPDATE skipper_campaign_incoming_scan_checkpoints

          SET scanState = ${adjusted.scanState},

              checkpointVersion =
                ${adjusted.checkpointVersion},

              activeRunId =
                ${adjusted.activeRunId},

              conversationAfterReservationId =
                ${adjusted.conversationAfterReservationId},

              continuationReservationId =
                ${adjusted.continuationReservationId},

              continuationThreadId =
                ${adjusted.continuationThreadId},

              afterProviderMessageId =
                ${adjusted.afterProviderMessageId},

              afterInternalDateMs =
                ${adjusted.afterInternalDateMs},

              attemptReservationId =
                ${adjusted.attemptReservationId},

              attemptThreadId =
                ${adjusted.attemptThreadId},

              completedThreadCount =
                ${adjusted.completedThreadCount},

              examinedCount =
                ${adjusted.examinedCount},

              excludedCount =
                ${adjusted.excludedCount},

              contentNotConfirmedCount =
                ${adjusted.contentNotConfirmedCount},

              persistedCount =
                ${adjusted.persistedCount},

              outcomeCode =
                ${adjusted.outcomeCode},

              updatedAt = UTC_TIMESTAMP(6)

          WHERE campaignRequestId =
              ${before.campaignRequestId}

            AND authorityGeneration =
              ${before.authorityGeneration}

            AND scanId = ${before.scanId}

            AND checkpointVersion =
              ${before.checkpointVersion}

            AND activeRunId = ${runId}
            AND lastRunId = ${runId}

            AND mailboxKey = ${mailboxKey}
            AND agentId = ${config.agentId}
            AND authorizedBy = ${scope.authorizedBy}

            AND scanState = 'running'

            AND attemptReservationId =
              ${before.attemptReservationId}

            AND attemptThreadId =
              ${before.attemptThreadId}

            AND contentNotConfirmedCount = 0
            AND outcomeCode IS NULL
            AND scanCompletedAt IS NULL
        `);

        assertScopeCurrent();

        if (!affectedOne(mutation)) {
          return progressReject();
        }

        const confirmed = await readLockedCheckpoint(
          transaction,
          scope.campaignRequestId,
          scope.authorityGeneration,
          signal
        );

        assertScopeCurrent();

        if (
          !confirmed ||
          !exactFields(
            confirmed,
            stableFields(adjusted)
          ) ||
          confirmed.scanStartedAtUs !==
            previous.scanStartedAtUs ||
          confirmed.scanCompletedAtUs !== null ||
          confirmed.updatedAtUs <
            previous.updatedAtUs ||
          deriveSkipperCampaignIncomingScanContinuation(
            confirmed,
            runId
          ) !== null
        ) return progressReject();

        const evidence: ProgressEvidence =
          Object.freeze({
            status: plan.disposition,
            campaignRunId: runId,
            checkpoint: confirmed,

            examinedDelta: plan.examinedDelta,
            excludedDelta: plan.excludedDelta,
            contentNotConfirmedDelta:
              plan.contentNotConfirmedDelta,
            persistedDelta: plan.persistedDelta,
            suppressionScreened,
            suppressionPersisted,

            persistedEvidenceVerified: true as const,
            progressRecordedInTransaction: true as const,

            scanCompleted: false as const,
            commitConfirmed: false as const,

            expiresAt: scope.expiresAt,

            ...RESTRICTED,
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
      committed !== observed.evidence ||
      committed.expiresAt <=
        Math.floor(Date.now() / 1000)
    ) return progressReject();

    return Object.freeze({
      status: committed.status,
      campaignRunId: runId,
      checkpoint: committed.checkpoint,

      examinedDelta: committed.examinedDelta,
      excludedDelta: committed.excludedDelta,
      contentNotConfirmedDelta:
        committed.contentNotConfirmedDelta,
      persistedDelta: committed.persistedDelta,
      suppressionScreened: committed.suppressionScreened,
      suppressionPersisted: committed.suppressionPersisted,

      persistedEvidenceVerified: true as const,
      progressRecorded: true as const,

      scanCompleted: false as const,
      commitConfirmed: true as const,

      ...RESTRICTED,
    });

  } catch {
    // Unknown outcomes may already have committed.
    // Never retry, reset, release ownership or
    // manufacture a successful progress receipt.
    return progressReject();
  }
}

export type CampaignIncomingScanCompletionReceipt =
  Readonly<{
    status: "complete";
    campaignRunId: string;
    checkpoint: CampaignIncomingScanCheckpoint;
    scanCompleted: true;
    commitConfirmed: true;
  } & typeof RESTRICTED>;

type CompletionSelection =
  Awaited<ReturnType<
    typeof import(
      "./skipper-campaign-conversation-selection"
    ).selectSkipperCampaignConversationPage
  >>;

type CompletionEvidence =
  Readonly<{
    checkpoint: CampaignIncomingScanCheckpoint;
    expiresAt: number;
    scanCompletedInTransaction: true;
    commitConfirmed: false;
  }>;

function rejectCompletion(): never {
  throw new Error(
    "CAMPAIGN_INCOMING_SCAN_COMPLETION_UNCONFIRMED"
  );
}

/**
 * Complete a durable incoming campaign scan only
 * after independently confirming conversation
 * exhaustion under current scheduler ownership.
 *
 * Partial conversations, unresolved attempts and
 * unconfirmed content cannot complete a scan.
 *
 * No provider access, correspondence mutation,
 * automatic retry or scheduler ownership release.
 */
export async function completeSkipperCampaignIncomingScan(
  claim: CampaignIncomingScanClaimReceipt,
  selection: CompletionSelection,
  parentSignal?: AbortSignal
): Promise<CampaignIncomingScanCompletionReceipt> {
  parentSignal?.throwIfAborted();

  if (
    !immutableDataRecord(claim) ||
    claim.status !== "claimed" ||
    claim.commitConfirmed !== true ||
    typeof claim.campaignRunId !== "string" ||
    !UUID.test(claim.campaignRunId) ||
    !exactImmutableRecord(claim, {
      status: "claimed",
      campaignRunId: claim.campaignRunId,
      checkpoint: claim.checkpoint,
      continuation: claim.continuation,
      commitConfirmed: true,
      ...RESTRICTED,
    })
  ) return rejectCompletion();

  const runId = claim.campaignRunId;

  const previous =
    normalizeSkipperCampaignIncomingScanCheckpoint(
      claim.checkpoint
    );

  if (
    !previous ||
    !exactImmutableRecord(
      claim.checkpoint,
      previous
    ) ||
    previous.scanState !== "running" ||
    previous.activeRunId !== runId ||
    previous.lastRunId !== runId ||
    previous.checkpointVersion >=
      Number.MAX_SAFE_INTEGER ||
    previous.attemptReservationId !== null ||
    previous.attemptThreadId !== null ||
    previous.continuationReservationId !== null ||
    previous.continuationThreadId !== null ||
    previous.afterProviderMessageId !== null ||
    previous.afterInternalDateMs !== null ||
    previous.contentNotConfirmedCount !== 0 ||
    previous.outcomeCode !== null ||
    previous.scanCompletedAtUs !== null
  ) return rejectCompletion();

  const continuation =
    deriveSkipperCampaignIncomingScanContinuation(
      previous,
      runId
    );

  if (
    !continuation ||
    continuation.candidateCursor !== null ||
    !exactScanContinuation(
      claim.continuation,
      continuation
    )
  ) return rejectCompletion();

  if (
    !immutableDataRecord(selection) ||
    !exactImmutableRecord(selection, {
      campaignRunId: runId,
      page: selection.page,
      commitConfirmed: true,
      selectionOnly: true,
      mailboxReadAuthorized: false,
      replyAuthorized: false,
      notificationAuthorized: false,
      transmissionAuthorized: false,
      ownershipReleaseAllowed: false,
    })
  ) return rejectCompletion();

  const page = selection.page;

  if (
    !immutableDataRecord(page) ||
    page.status !== "selected" ||
    !immutableDataArray(page.threads) ||
    page.threads.length !== 0 ||
    page.nextCursor !== null ||
    !immutableDataRecord(page.scope) ||
    !exactImmutableRecord(page, {
      status: "selected",
      scope: page.scope,
      threads: page.threads,
      nextCursor: null,
      mailboxReadAuthorized: false,
      replyAuthorized: false,
      notificationAuthorized: false,
      transmissionAuthorized: false,
    })
  ) return rejectCompletion();

  const selectedScope = page.scope;

  if (
    selectedScope.status !== "selected" ||
    selectedScope.campaignRunId !== runId ||
    selectedScope.stage !== "incoming_sync" ||
    selectedScope.campaignRequestId !==
      previous.campaignRequestId ||
    selectedScope.authorityGeneration !==
      previous.authorityGeneration ||
    selectedScope.authorizedBy !==
      previous.authorizedBy ||
    selectedScope.scopeVerified !== true ||
    selectedScope.schedulerLockedInTransaction
      !== true ||
    selectedScope.incomingReadAuthorized !== false ||
    selectedScope.commitConfirmed !== false ||
    !denied(selectedScope) ||
    typeof selectedScope.repliesEnabled !== "boolean" ||
    typeof selectedScope.notificationsEnabled !== "boolean" ||
    !Number.isSafeInteger(
      selectedScope.authorizedAfter
    ) ||
    selectedScope.authorizedAfter <= 0 ||
    !Number.isSafeInteger(selectedScope.expiresAt) ||
    selectedScope.expiresAt <=
      selectedScope.authorizedAfter
  ) return rejectCompletion();

  try {
    if (!enabled()) return rejectCompletion();

    const adminUsername =
      (process.env.ADMIN_USERNAME ?? "").trim();

    if (!adminUsername) return rejectCompletion();

    const config = configuration();

    if (
      normalizeCorrespondenceAddress(config.mailbox)
        !== config.mailbox ||
      !/^[A-Za-z0-9_.:-]{1,191}$/.test(
        config.agentId
      )
    ) return rejectCompletion();

    const mailboxKey = createHash("sha256")
      .update(config.mailbox, "utf8")
      .digest("hex");

    if (
      mailboxKey !== previous.mailboxKey ||
      config.agentId !== previous.agentId
    ) return rejectCompletion();

    const deadline = AbortSignal.timeout(DEADLINE_MS);

    const signal = parentSignal
      ? AbortSignal.any([parentSignal, deadline])
      : deadline;

    function assertCurrent(): void {
      signal.throwIfAborted();

      const now = Math.floor(Date.now() / 1000);

      if (
        !enabled() ||
        (process.env.ADMIN_USERNAME ?? "").trim()
          !== adminUsername ||
        !sameConfiguration(configuration(), config) ||
        selectedScope.authorizedAfter > now ||
        selectedScope.expiresAt <= now
      ) rejectCompletion();
    }

    const observed: {
      evidence?: CompletionEvidence;
    } = {};

    assertCurrent();

    const committed = await withSkipperCommercialDb(
      db => db.transaction(async transaction => {
        assertCurrent();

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
          !immutableDataRecord(fence) ||
          fence.runId !== runId ||
          fence.stage !== "incoming_sync" ||
          fence.ownershipVerified !== true ||
          fence.schedulerLockedInTransaction !== true ||
          fence.incomingReadAuthorized !== false ||
          fence.recoveryAuthorized !== false ||
          fence.commitConfirmed !== false ||
          !denied(fence)
        ) return rejectCompletion();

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
          scope.status !== "selected" ||
          !exactImmutableRecord(
            scope,
            selectedScope
          )
        ) return rejectCompletion();

        const otherHolds =
          await transaction.execute(sql`
            SELECT 1 AS blocked

            FROM skipper_campaign_incoming_scan_checkpoints

            WHERE scanState IN ('running', 'review')

              AND NOT (
                campaignRequestId =
                  ${previous.campaignRequestId}

                AND authorityGeneration =
                  ${previous.authorityGeneration}
              )

            LIMIT 1
            FOR UPDATE
          `);

        assertCurrent();

        if (
          resultRows(otherHolds).length !== 0
        ) return rejectCompletion();

        const locked = await readLockedCheckpoint(
          transaction,
          previous.campaignRequestId,
          previous.authorityGeneration,
          signal
        );

        assertCurrent();

        if (
          !locked ||
          !exactImmutableRecord(
            locked,
            previous
          )
        ) return rejectCompletion();

        const lockedContinuation =
          deriveSkipperCampaignIncomingScanContinuation(
            locked,
            runId
          );

        if (
          !lockedContinuation ||
          lockedContinuation.candidateCursor !== null ||
          !exactScanContinuation(
            lockedContinuation,
            continuation
          )
        ) return rejectCompletion();

        // Never trust an earlier empty selection
        // without independently reproducing it.
        const freshPage =
          await inspectLockedSkipperCampaignConversationThreads(
            transaction,
            runId,
            lockedContinuation.conversationCursor,
            signal
          );

        assertCurrent();

        if (
          !immutableDataRecord(freshPage) ||
          freshPage.status !== "selected" ||
          !exactImmutableRecord(
            freshPage.scope,
            scope
          ) ||
          !immutableDataArray(
            freshPage.threads
          ) ||
          freshPage.threads.length !== 0 ||
          !exactImmutableRecord(freshPage, {
            status: "selected",
            scope: freshPage.scope,
            threads: freshPage.threads,
            nextCursor: null,
            mailboxReadAuthorized: false,
            replyAuthorized: false,
            notificationAuthorized: false,
            transmissionAuthorized: false,
          })
        ) return rejectCompletion();

        // This run has no durable conversation attempt.
        // Any associated persistence is inconsistent.
        const unexpectedPersistence =
          await transaction.execute(sql`
            SELECT 1 AS blocked

            FROM skipper_campaign_incoming_correspondence

            WHERE incomingRunId = ${runId}

            LIMIT 1
            FOR UPDATE
          `);

        assertCurrent();

        if (
          resultRows(unexpectedPersistence).length !== 0
        ) return rejectCompletion();

        const coverage=await assertLockedSkipperCampaignIncomingSuppressionCoverage(transaction,runId,scope,signal);
        assertCurrent();
        if (!coverage || !immutableDataRecord(coverage) || coverage.campaignRunId!==runId ||
            coverage.campaignRequestId!==scope.campaignRequestId || coverage.suppressionCoverageVerified!==true ||
            coverage.commitConfirmed!==false || coverage.automaticRetryAllowed!==false || !denied(coverage)) return rejectCompletion();

        const version =
          previous.checkpointVersion + 1;

        const expected: StableCheckpoint = {
          ...stableFields(previous),
          scanState: "complete",
          checkpointVersion: version,
          activeRunId: null,
          outcomeCode: "SCAN_COMPLETE",
        };

        const mutation =
          await transaction.execute(sql`
            UPDATE skipper_campaign_incoming_scan_checkpoints

            SET scanState = 'complete',
                checkpointVersion = ${version},
                activeRunId = NULL,
                outcomeCode = 'SCAN_COMPLETE',
                scanCompletedAt = UTC_TIMESTAMP(6),
                updatedAt = UTC_TIMESTAMP(6)

            WHERE campaignRequestId =
                ${previous.campaignRequestId}

              AND authorityGeneration =
                ${previous.authorityGeneration}

              AND scanId = ${previous.scanId}

              AND checkpointVersion =
                ${previous.checkpointVersion}

              AND lastRunId = ${runId}

              AND activeRunId = ${runId}

              AND mailboxKey = ${mailboxKey}

              AND agentId = ${config.agentId}

              AND authorizedBy =
                ${previous.authorizedBy}

              AND scanState = 'running'

              AND conversationAfterReservationId
                <=> ${previous.conversationAfterReservationId}

              AND continuationReservationId IS NULL

              AND continuationThreadId IS NULL

              AND afterProviderMessageId IS NULL

              AND afterInternalDateMs IS NULL

              AND attemptReservationId IS NULL

              AND attemptThreadId IS NULL

              AND contentNotConfirmedCount = 0

              AND outcomeCode IS NULL

              AND scanCompletedAt IS NULL
          `);

        assertCurrent();

        if (!affectedOne(mutation)) {
          return rejectCompletion();
        }

        const confirmed =
          await readLockedCheckpoint(
            transaction,
            previous.campaignRequestId,
            previous.authorityGeneration,
            signal
          );

        assertCurrent();

        if (
          !confirmed ||
          !exactFields(confirmed, expected) ||
          confirmed.scanStartedAtUs !==
            previous.scanStartedAtUs ||
          confirmed.scanCompletedAtUs === null ||
          confirmed.scanCompletedAtUs <
            previous.updatedAtUs ||
          confirmed.updatedAtUs <
            confirmed.scanCompletedAtUs ||
          deriveSkipperCampaignIncomingScanContinuation(
            confirmed,
            runId
          ) !== null
        ) return rejectCompletion();

        const evidence: CompletionEvidence =
          Object.freeze({
            checkpoint: confirmed,
            expiresAt: scope.expiresAt,
            scanCompletedInTransaction: true,
            commitConfirmed: false,
          });

        assertCurrent();

        observed.evidence = evidence;

        return evidence;
      }),
      signal
    );

    assertCurrent();

    if (
      !observed.evidence ||
      committed !== observed.evidence ||
      committed.scanCompletedInTransaction !== true ||
      committed.commitConfirmed !== false ||
      committed.expiresAt <=
        Math.floor(Date.now() / 1000)
    ) return rejectCompletion();

    return Object.freeze({
      status: "complete" as const,
      campaignRunId: runId,
      checkpoint: committed.checkpoint,
      scanCompleted: true as const,
      commitConfirmed: true as const,
      ...RESTRICTED,
    });

  } catch {
    // A commit may already have occurred.
    // Do not retry or release scheduler ownership.
    return rejectCompletion();
  }
}


// Shared read-only locked checkpoint normalization; no mutation or authority.
export { readLockedCheckpoint as readLockedSkipperCampaignIncomingScanCheckpoint };
