import "server-only";

import { createHash } from "node:crypto";

import {
  campaignRegistrationEnabled,
} from "./skipper-campaign-registration-claim";

import {
  readSkipperCommercialExecutionMode,
} from "./skipper-campaign-registration-stage";

import {
  getSkipperGoogleConfig,
} from "./skipper-google-config";

import {
  normalizeCorrespondenceAddress,
} from "./skipper-correspondence-identity";

import {
  claimSkipperCampaignIncomingScan,
  markSkipperCampaignIncomingScanAttempt,
  recordSkipperCampaignIncomingScanProgress,
  completeSkipperCampaignIncomingScan,
} from "./skipper-campaign-incoming-scan-checkpoint-store";

import {
  normalizeSkipperCampaignIncomingScanCheckpoint,
  deriveSkipperCampaignIncomingScanContinuation,
  type CampaignIncomingScanCheckpoint,
  type CampaignIncomingScanContinuation,
} from "./skipper-campaign-incoming-scan-checkpoint-policy";

import {
  selectSkipperCampaignConversationPage,
} from "./skipper-campaign-conversation-selection";

import {
  processSkipperCampaignIncomingThread,
} from "./skipper-campaign-incoming-thread-processing";

import {
  planSkipperCampaignIncomingScanProgress,
  planSkipperCampaignIncomingSuppressionProgress,
} from "./skipper-campaign-incoming-scan-progress-policy";

const DEADLINE_MS = 180000;

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

const RESERVATION =
  /^skipper-[a-f0-9]{64}$/;

const PROVIDER_ID =
  /^[A-Za-z0-9_-]{1,191}$/;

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
  "SKIPPER_CAMPAIGN_INCOMING_SCAN_EXECUTION_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_SUPPRESSION_ENABLED",
] as const;

// A scheduler deferral marker, never a provider token
// or a transferable continuation credential.
const DEFERRED = "CAMPAIGN_INCOMING_SCAN_PENDING";

const DENIED = {
  replyAuthorized: false,
  notificationAuthorized: false,
  transmissionAuthorized: false,
  ownershipReleaseAllowed: false,
} as const;

const RESTRICTED = {
  ...DENIED,
  mailboxReadAuthorized: false,
  persistenceAuthorized: false,
  automaticRetryAllowed: false,
} as const;

type StageStatus =
  | "disabled"
  | "none"
  | "ready"
  | "complete";

export type CampaignIncomingScanStageReceipt =
  Readonly<{
    status: StageStatus;
    campaignRunId: string;
    processed: 0 | 1;
    nextPageToken: string | null;
    scanCompleted: boolean;
    commitConfirmed: boolean;
  } & typeof RESTRICTED>;

function reject(): never {
  throw new Error(
    "CAMPAIGN_INCOMING_SCAN_STAGE_UNCONFIRMED"
  );
}

function enabled(): boolean {
  return (
    readSkipperCommercialExecutionMode() ===
      "campaign" &&
    campaignRegistrationEnabled() &&
    FLAGS.every(
      flag => process.env[flag] === "true"
    )
  );
}

function frozenRecord(
  value: unknown
): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.isFrozen(value) &&
    (
      Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null
    ) &&
    Reflect.ownKeys(value).every(key => {
      const descriptor =
        Object.getOwnPropertyDescriptor(value, key);

      return (
        typeof key === "string" &&
        !!descriptor &&
        descriptor.enumerable === true &&
        Object.prototype.hasOwnProperty.call(
          descriptor,
          "value"
        )
      );
    })
  );
}

function frozenArray(value: unknown): boolean {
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
      !descriptor.enumerable ||
      !Object.prototype.hasOwnProperty.call(
        descriptor,
        "value"
      )
    ) return false;
  }

  return true;
}

function exactRecord(
  actual: unknown,
  expected: object
): boolean {
  if (!frozenRecord(actual)) return false;

  const fields =
    Object.entries(expected);

  return (
    Reflect.ownKeys(actual).length === fields.length &&
    fields.every(
      ([key, value]) =>
        Object.prototype.hasOwnProperty.call(
          actual,
          key
        ) &&
        Object.is(actual[key], value)
    )
  );
}

function exactOptional(
  actual: unknown,
  expected: object | null
): boolean {
  return expected === null
    ? actual === null
    : exactRecord(actual, expected);
}

function exactContinuation(
  actual: unknown,
  expected: CampaignIncomingScanContinuation
): boolean {
  return (
    frozenRecord(actual) &&
    exactRecord(actual, {
      ...expected,
      conversationCursor:
        actual.conversationCursor,
      candidateCursor:
        actual.candidateCursor,
    }) &&
    exactOptional(
      actual.conversationCursor,
      expected.conversationCursor
    ) &&
    exactOptional(
      actual.candidateCursor,
      expected.candidateCursor
    )
  );
}

function normalized(
  input: unknown
): CampaignIncomingScanCheckpoint {
  if (!frozenRecord(input)) return reject();

  const checkpoint =
    normalizeSkipperCampaignIncomingScanCheckpoint(
      input
    );

  if (
    !checkpoint ||
    !exactRecord(input, checkpoint)
  ) return reject();

  return checkpoint;
}

function stableFields(
  checkpoint: CampaignIncomingScanCheckpoint
) {
  const {
    scanStartedAtUs,
    scanCompletedAtUs,
    updatedAtUs,
    ...fields
  } = checkpoint;

  return Object.freeze(fields);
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

function receipt(
  runId: string,
  status: StageStatus,
  processed: 0 | 1 = 0
): CampaignIncomingScanStageReceipt {
  return Object.freeze({
    status,
    campaignRunId: runId,
    processed,
    nextPageToken:
      status === "ready" ||
      status === "disabled"
        ? DEFERRED
        : null,
    scanCompleted: status === "complete",
    commitConfirmed: status !== "disabled",
    ...RESTRICTED,
  });
}

/**
 * Execute one guarded unit of incoming campaign work.
 *
 * No caller-supplied cursors, external evidence or
 * checkpoint identities are accepted.
 *
 * Every conversation execution requires a committed
 * durable attempt marker before provider access.
 *
 * Progress is independently verified and committed.
 * Scan completion requires a separately verified
 * empty conversation page.
 *
 * Review and uncertain execution outcomes throw.
 * The caller's scheduler must retain ownership.
 *
 * No direct provider access, database mutations,
 * automatic retry, reply execution or release.
 */
export async function runSkipperCampaignIncomingScanStage(
  runId: string,
  parentSignal?: AbortSignal
): Promise<CampaignIncomingScanStageReceipt> {
  parentSignal?.throwIfAborted();

  if (
    typeof runId !== "string" ||
    !UUID.test(runId)
  ) return reject();

  if (!enabled()) {
    return receipt(runId, "disabled");
  }

  try {
    const adminUsername =
      (process.env.ADMIN_USERNAME ?? "").trim();

    if (!adminUsername) return reject();

    const config = configuration();

    if (
      normalizeCorrespondenceAddress(config.mailbox)
        !== config.mailbox ||
      !/^[A-Za-z0-9_.:-]{1,191}$/.test(
        config.agentId
      )
    ) return reject();

    const mailboxKey = createHash("sha256")
      .update(config.mailbox, "utf8")
      .digest("hex");

    const deadline =
      AbortSignal.timeout(DEADLINE_MS);

    const signal = parentSignal
      ? AbortSignal.any([deadline, parentSignal])
      : deadline;

    let scopeWindow:
      Readonly<{
        authorizedAfter: number;
        expiresAt: number;
        notificationsEnabled: boolean;
      }> | null = null;

    function assertCurrent(): void {
      signal.throwIfAborted();

      const now = Math.floor(Date.now() / 1000);

      if (
        !enabled() ||
        (process.env.ADMIN_USERNAME ?? "").trim()
          !== adminUsername ||
        !exactRecord(configuration(), config) ||
        (
          scopeWindow !== null &&
          (
            scopeWindow.authorizedAfter > now ||
            scopeWindow.expiresAt <= now ||
            (scopeWindow.notificationsEnabled && process.env.SKIPPER_CAMPAIGN_EXECUTIVE_NOTIFICATION_ENABLED !== "true")
          )
        )
      ) reject();
    }

    assertCurrent();

    const claim =
      await claimSkipperCampaignIncomingScan(
        runId,
        signal
      );

    assertCurrent();

    if (
      !frozenRecord(claim) ||
      claim.campaignRunId !== runId ||
      claim.commitConfirmed !== true
    ) return reject();

    if (claim.status === "none") {
      if (!exactRecord(claim, {
        status: "none",
        campaignRunId: runId,
        commitConfirmed: true,
        ...RESTRICTED,
      })) return reject();

      return receipt(runId, "none");
    }

    if (
      claim.status !== "claimed" ||
      !exactRecord(claim, {
        status: "claimed",
        campaignRunId: runId,
        checkpoint: claim.checkpoint,
        continuation: claim.continuation,
        commitConfirmed: true,
        ...RESTRICTED,
      })
    ) return reject();

    const previous = normalized(
      claim.checkpoint
    );

    if (
      previous.scanState !== "running" ||
      previous.lastRunId !== runId ||
      previous.activeRunId !== runId ||
      previous.mailboxKey !== mailboxKey ||
      previous.agentId !== config.agentId
    ) return reject();

    const continuation =
      deriveSkipperCampaignIncomingScanContinuation(
        previous,
        runId
      );

    if (
      !continuation ||
      !exactContinuation(
        claim.continuation,
        continuation
      )
    ) return reject();

    assertCurrent();

    const selection =
      await selectSkipperCampaignConversationPage(
        runId,
        continuation.conversationCursor,
        signal
      );

    assertCurrent();

    if (
      !frozenRecord(selection) ||
      !exactRecord(selection, {
        campaignRunId: runId,
        page: selection.page,
        commitConfirmed: true,
        selectionOnly: true,
        mailboxReadAuthorized: false,
        ...DENIED,
      })
    ) return reject();

    const page = selection.page;

    if (
      !frozenRecord(page) ||
      page.status !== "selected" ||
      !frozenRecord(page.scope) ||
      !frozenArray(page.threads) ||
      page.threads.length > 10 ||
      !exactRecord(page, {
        status: "selected",
        scope: page.scope,
        threads: page.threads,
        nextCursor: page.nextCursor,
        mailboxReadAuthorized: false,
        replyAuthorized: false,
        notificationAuthorized: false,
        transmissionAuthorized: false,
      })
    ) return reject();

    const scope = page.scope;

    if (
      scope.status !== "selected" ||
      scope.stage !== "incoming_sync" ||
      scope.campaignRunId !== runId ||
      scope.campaignRequestId !==
        previous.campaignRequestId ||
      scope.authorityGeneration !==
        previous.authorityGeneration ||
      scope.authorizedBy !== previous.authorizedBy ||
      typeof scope.notificationsEnabled !== "boolean" ||
      (scope.notificationsEnabled && process.env.SKIPPER_CAMPAIGN_EXECUTIVE_NOTIFICATION_ENABLED !== "true") ||
      scope.scopeVerified !== true ||
      scope.schedulerLockedInTransaction !== true ||
      scope.incomingReadAuthorized !== false ||
      scope.commitConfirmed !== false ||
      scope.replyAuthorized !== false ||
      scope.notificationAuthorized !== false ||
      scope.transmissionAuthorized !== false ||
      scope.ownershipReleaseAllowed !== false ||
      !Number.isSafeInteger(scope.authorizedAfter) ||
      scope.authorizedAfter <= 0 ||
      !Number.isSafeInteger(scope.expiresAt) ||
      scope.expiresAt <= scope.authorizedAfter
    ) return reject();

    scopeWindow = Object.freeze({
      authorizedAfter: scope.authorizedAfter,
      expiresAt: scope.expiresAt,
      notificationsEnabled: scope.notificationsEnabled,
    });

    assertCurrent();

    if (page.threads.length === 0) {
      if (
        page.nextCursor !== null ||
        continuation.candidateCursor !== null
      ) return reject();

      const completed =
        await completeSkipperCampaignIncomingScan(
          claim,
          selection,
          signal
        );

      assertCurrent();

      if (
        !frozenRecord(completed) ||
        !exactRecord(completed, {
          status: "complete",
          campaignRunId: runId,
          checkpoint: completed.checkpoint,
          scanCompleted: true,
          commitConfirmed: true,
          ...RESTRICTED,
        })
      ) return reject();

      const finalCheckpoint =
        normalized(completed.checkpoint);

      if (
        !exactRecord(
          stableFields(finalCheckpoint),
          {
            ...stableFields(previous),
            scanState: "complete",
            checkpointVersion:
              previous.checkpointVersion + 1,
            activeRunId: null,
            outcomeCode: "SCAN_COMPLETE",
          }
        ) ||
        finalCheckpoint.scanStartedAtUs !==
          previous.scanStartedAtUs ||
        finalCheckpoint.scanCompletedAtUs === null ||
        finalCheckpoint.scanCompletedAtUs <
          previous.updatedAtUs ||
        finalCheckpoint.updatedAtUs <
          finalCheckpoint.scanCompletedAtUs ||
        deriveSkipperCampaignIncomingScanContinuation(
          finalCheckpoint,
          runId
        ) !== null
      ) return reject();

      return receipt(runId, "complete");
    }

    const first = page.threads[0];

    if (
      !frozenRecord(first) ||
      typeof first.reservationId !== "string" ||
      !RESERVATION.test(first.reservationId) ||
      typeof first.providerThreadId !== "string" ||
      !PROVIDER_ID.test(first.providerThreadId) ||
      first.campaignRequestId !==
        previous.campaignRequestId ||
      first.authorityGeneration !==
        previous.authorityGeneration ||
      first.authorizedBy !== previous.authorizedBy ||
      (
        continuation.conversationCursor !== null &&
        first.reservationId <=
          continuation.conversationCursor.afterReservationId
      ) ||
      (
        continuation.candidateCursor !== null &&
        (
          continuation.candidateCursor.reservationId !==
            first.reservationId ||
          continuation.candidateCursor.providerThreadId !==
            first.providerThreadId
        )
      )
    ) return reject();

    assertCurrent();

    // This durable transaction must commit before
    // any thread processing can begin.
    const attempt =
      await markSkipperCampaignIncomingScanAttempt(
        claim,
        selection,
        signal
      );

    assertCurrent();

    if (
      !frozenRecord(attempt) ||
      !exactRecord(attempt, {
        status: "attempt_recorded",
        campaignRunId: runId,
        checkpoint: attempt.checkpoint,
        reservationId: first.reservationId,
        providerThreadId: first.providerThreadId,
        conversationCursor:
          attempt.conversationCursor,
        candidateCursor:
          attempt.candidateCursor,
        attemptRecorded: true,
        commitConfirmed: true,
        ...RESTRICTED,
      }) ||
      !exactOptional(
        attempt.conversationCursor,
        continuation.conversationCursor
      ) ||
      !exactOptional(
        attempt.candidateCursor,
        continuation.candidateCursor
      )
    ) return reject();

    const marked =
      normalized(attempt.checkpoint);

    if (
      !exactRecord(
        stableFields(marked),
        {
          ...stableFields(previous),
          checkpointVersion:
            previous.checkpointVersion + 1,
          attemptReservationId:
            first.reservationId,
          attemptThreadId:
            first.providerThreadId,
        }
      ) ||
      marked.scanStartedAtUs !==
        previous.scanStartedAtUs ||
      marked.updatedAtUs <
        previous.updatedAtUs ||
      marked.scanCompletedAtUs !== null ||
      deriveSkipperCampaignIncomingScanContinuation(
        marked,
        runId
      ) !== null
    ) return reject();

    assertCurrent();

    const processing =
      await processSkipperCampaignIncomingThread(
        selection,
        attempt.reservationId,
        attempt.conversationCursor,
        attempt.candidateCursor,
        signal
      );

    assertCurrent();

    if (!processing) return reject();

    // Validate the bounded processing outcome before
    // requesting the independent transaction writer.
    const plan =
      planSkipperCampaignIncomingScanProgress(
        attempt,
        processing
      );

    if (
      !plan ||
      !frozenRecord(plan) ||
      plan.campaignRunId !== runId ||
      !exactRecord(plan.before, marked) ||
      plan.progressPlanOnly !== true ||
      plan.persistedEvidenceVerified !== false ||
      plan.commitConfirmed !== false ||
      (
        plan.expected.scanState !== "ready" &&
        plan.expected.scanState !== "review"
      )
    ) return reject();

    assertCurrent();

    const progress =
      await recordSkipperCampaignIncomingScanProgress(
        attempt,
        selection,
        processing,
        signal
      );

    assertCurrent();

    if (
      !frozenRecord(progress) ||
      !exactRecord(progress, {
        status: plan.expected.scanState,
        campaignRunId: runId,
        checkpoint: progress.checkpoint,
        examinedDelta: plan.examinedDelta,
        excludedDelta: plan.excludedDelta,
        contentNotConfirmedDelta:
          plan.contentNotConfirmedDelta,
        persistedDelta: plan.persistedDelta,
        suppressionScreened: plan.persistedDelta===1,
        suppressionPersisted: progress.suppressionPersisted,
        persistedEvidenceVerified: true,
        progressRecorded: true,
        scanCompleted: false,
        commitConfirmed: true,
        ...RESTRICTED,
      })
    ) return reject();

    if (typeof progress.suppressionPersisted!=="boolean" ||
        (progress.suppressionPersisted && !progress.suppressionScreened)) return reject();
    const adjusted=planSkipperCampaignIncomingSuppressionProgress(plan,progress.suppressionPersisted);
    if (!adjusted) return reject();
    const confirmed =
      normalized(progress.checkpoint);

    if (
      !exactRecord(
        stableFields(confirmed),
        stableFields(adjusted)
      ) ||
      confirmed.scanStartedAtUs !==
        marked.scanStartedAtUs ||
      confirmed.updatedAtUs < marked.updatedAtUs ||
      confirmed.scanCompletedAtUs !== null
    ) return reject();

    // A committed review checkpoint is not a safe
    // continuation or ownership release outcome.
    if (
      progress.status !== "ready" ||
      confirmed.scanState !== "ready" ||
      confirmed.activeRunId !== null ||
      confirmed.attemptReservationId !== null ||
      confirmed.attemptThreadId !== null ||
      confirmed.contentNotConfirmedCount !== 0 ||
      (
        progress.persistedDelta !== 0 &&
        progress.persistedDelta !== 1
      )
    ) return reject();

    return receipt(
      runId,
      "ready",
      progress.persistedDelta
    );

  } catch {
    // A claim, attempt or persistence may have
    // committed. Never retry or erase uncertainty.
    return reject();
  }
}
