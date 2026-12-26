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

import {
  readSkipperCommercialExecutionMode,
  runSkipperCampaignRegistrationStage,
} from "./skipper-campaign-registration-stage";

import {
  campaignRegistrationEnabled,
} from "./skipper-campaign-registration-claim";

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
  const mode = readSkipperCommercialExecutionMode();

  function selectedModeEnabled(): boolean {
    return (
      mode !== "blocked" &&
      readSkipperCommercialExecutionMode() === mode &&
      executionEnabled() &&
      (
        mode !== "campaign" ||
        campaignRegistrationEnabled()
      )
    );
  }

  if (!selectedModeEnabled()) {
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

    if (!selectedModeEnabled()) {
      throw new Error("Commercial execution mode unavailable.");
    }

    await assertSkipperCommercialExecution(runId!, signal);

    signal.throwIfAborted();

    if (!selectedModeEnabled()) {
      throw new Error("Commercial execution mode changed.");
    }
  }

  const result = await executeSkipperCommercialCycle({
    signal,

    assertOwnership,

    recordStage: stage =>
      recordSkipperCommercialStage(runId, stage, signal),

    synchronize: async syncSignal => {
      await assertOwnership();

      if (mode === "campaign") {
        // Campaign incoming synchronization is not yet connected.
        // Do not access the legacy pilot mailbox or checkpoint.
        return {
          processed: 0,
          nextPageToken: null,
        };
      }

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

      if (mode === "campaign") {
        const campaign =
          await runSkipperCampaignRegistrationStage(
            runId,
            workerSignal
          );

        return {
          sent: campaign.sent,
          review:
            campaign.status === "review"
              ? Math.max(1, campaign.review)
              : campaign.review,
        };
      }

      return deliverAutomaticSkipperRegistrationOutreach(
        workerSignal
      );
    },

    replies: async workerSignal => {
      await assertOwnership();

      if (mode === "campaign") {
        // Campaign reply execution is not yet connected.
        // Never substitute the legacy pilot reply worker.
        return {
          sent: 0,
          review: 0,
          errors: 0,
        };
      }

      return runSkipperIncomingReplyWorker(
        workerSignal
      );
    },
  });

  // Registration-only campaign cycles are not evidence
  // of completed incoming synchronization or reply execution.
  if (
    mode === "campaign" &&
    result.status === "completed"
  ) {
    result.status = "deferred";
    result.outcomeCode =
      "CAMPAIGN_CORRESPONDENCE_INTEGRATION_PENDING";
  }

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
