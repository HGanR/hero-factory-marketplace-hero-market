import "server-only";
import {
  loadSkipperCommercialPilotScope,
} from "./skipper-commercial-pilot-scope";

import {
  acquireSkipperCommercialExecution,
  assertSkipperCommercialExecution,
  recordSkipperCommercialStage,
  finalizeSkipperCommercialExecution,
} from "./skipper-commercial-execution-store";

import {
  executeSkipperCommercialCycle,
} from "./skipper-commercial-orchestrator";

import {
  advanceSkipperCommercialPagination,
} from "./skipper-commercial-pagination";

import {
  loadSkipperPaginationCheckpoint,
  persistSkipperPaginationCheckpoint,
} from "./skipper-commercial-pagination-store";

import {
  syncSkipperCorrespondencePage,
} from "./skipper-correspondence-store";

import {
  deliverAutomaticSkipperRegistrationOutreach,
} from "./skipper-registration-outreach-delivery";

import {
  runSkipperIncomingReplyWorker,
} from "./skipper-incoming-reply-worker";

import {
  isSkipperCommercialProviderConfigured,
} from "./skipper-commercial-ai-provider";

const EXECUTION_DEADLINE_MS = 180000;

function executionEnabled(): boolean {
  return [
    process.env.SKIPPER_COMMERCIAL_SCHEDULER_ENABLED,
    process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED,
    process.env.SKIPPER_REGISTRATION_OUTREACH_QUEUE_ENABLED,
    process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED,
    process.env.SKIPPER_OUTREACH_SEND_ENABLED,
    process.env.SKIPPER_LIVE_REPLY_DRAFT_ENABLED,
    process.env.SKIPPER_AUTOMATIC_REPLY_SEND_ENABLED,
    process.env.SKIPPER_AUTOMATIC_REPLY_WORKER_ENABLED,
  ].every(value => value === "true") &&
    isSkipperCommercialProviderConfigured();
}

/**
 * Internal execution adapter.
 * HTTP execution requires dedicated authorization and activation.
 * Requires persistent ownership and explicit activation.
 */
export async function runSkipperCommercialExecution(
  parentSignal?: AbortSignal
) {
  if (!executionEnabled()) {
    return { status: "disabled" as const };
  }

  const deadline = AbortSignal.timeout(
    EXECUTION_DEADLINE_MS
  );

  const signal = parentSignal
    ? AbortSignal.any([deadline, parentSignal])
    : deadline;

  signal.throwIfAborted();

  const runId = await acquireSkipperCommercialExecution(signal);

  if (!runId) {
    return { status: "busy" as const };
  }

  async function assertOwnership() {
    signal.throwIfAborted();

    if (!executionEnabled()) {
      throw new Error("Commercial execution disabled.");
    }

    await assertSkipperCommercialExecution(runId!, signal);

    signal.throwIfAborted();
  }

  const result = await executeSkipperCommercialCycle({
    signal,

    assertOwnership,

    recordStage: stage =>
      recordSkipperCommercialStage(runId, stage, signal),

    synchronize: async syncSignal => {
      await assertOwnership();

      const pilotScope =
        await loadSkipperCommercialPilotScope(syncSignal);

      const checkpoint =
        await loadSkipperPaginationCheckpoint(
          runId, pilotScope.checkpointKey, syncSignal
        );

      syncSignal.throwIfAborted();

      return advanceSkipperCommercialPagination(
        checkpoint,
        {
          signal: syncSignal,

          assertOwnership,

          synchronize: (pageToken, pageSignal) =>
            syncSkipperCorrespondencePage(
              pageToken, pageSignal, pilotScope
            ),

          persist: next =>
            persistSkipperPaginationCheckpoint(
              runId, next, pilotScope.checkpointKey, syncSignal
            ),
        }
      );
    },

    registration: async workerSignal => {
      await assertOwnership();

      return deliverAutomaticSkipperRegistrationOutreach(
        workerSignal
      );
    },

    replies: async workerSignal => {
      await assertOwnership();

      return runSkipperIncomingReplyWorker(
        workerSignal
      );
    },
  });

  // Finalization is independent of the parent cancellation.
  // Review outcomes retain ownership for reconciliation.
  await finalizeSkipperCommercialExecution(
    runId, result
  );

  return {
    runId,
    ...result,
  };
}
