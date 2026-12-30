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

import {
  runSkipperCampaignIncomingScanStage,
} from "./skipper-campaign-incoming-scan-stage";

import { campaignReplyStageConfigured, runSkipperCampaignReplyStage } from "./skipper-campaign-reply-stage";

const EXECUTION_DEADLINE_MS = 180000;

const INCOMING_DEFERRED =
  "CAMPAIGN_INCOMING_SCAN_PENDING";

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
 * Validate the restricted stage receipt before
 * allowing the commercial orchestrator to interpret it.
 *
 * A partial or disabled scan must defer.
 * No stage receipt grants downstream authority.
 */
function confirmedIncomingOutcome(
  runId: string,
  input: unknown
): {
  processed: number;
  nextPageToken: string | null;
} {
  const reject = (): never => {
    throw new Error(
      "CAMPAIGN_INCOMING_STAGE_RECEIPT_UNCONFIRMED"
    );
  };

  const restricted = [
    "mailboxReadAuthorized",
    "persistenceAuthorized",
    "replyAuthorized",
    "notificationAuthorized",
    "transmissionAuthorized",
    "ownershipReleaseAllowed",
    "automaticRetryAllowed",
  ] as const;

  const fields = [
    "status",
    "campaignRunId",
    "processed",
    "nextPageToken",
    "scanCompleted",
    "commitConfirmed",
    ...restricted,
  ];

  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    !Object.isFrozen(input) ||
    Reflect.ownKeys(input).length !== fields.length ||
    !fields.every(key => {
      const descriptor =
        Object.getOwnPropertyDescriptor(
          input, key
        );

      return (
        !!descriptor &&
        descriptor.enumerable &&
        Object.prototype.hasOwnProperty.call(
          descriptor, "value"
        )
      );
    })
  ) return reject();

  const value =
    input as Record<string, unknown>;

  if (
    value.campaignRunId !== runId ||
    !restricted.every(
      key => value[key] === false
    ) ||
    (
      value.processed !== 0 &&
      value.processed !== 1
    ) ||
    Object.is(value.processed, -0)
  ) return reject();

  switch (value.status) {
    case "disabled":
      if (
        value.commitConfirmed !== false ||
        value.scanCompleted !== false ||
        value.processed !== 0 ||
        value.nextPageToken !== INCOMING_DEFERRED
      ) return reject();

      return {
        processed: 0,
        nextPageToken: INCOMING_DEFERRED,
      };

    case "ready":
      if (
        value.commitConfirmed !== true ||
        value.scanCompleted !== false ||
        value.nextPageToken !== INCOMING_DEFERRED
      ) return reject();

      return {
        processed: value.processed,
        nextPageToken: INCOMING_DEFERRED,
      };

    case "none":
      if (
        value.commitConfirmed !== true ||
        value.scanCompleted !== false ||
        value.processed !== 0 ||
        value.nextPageToken !== null
      ) return reject();

      return {
        processed: 0,
        nextPageToken: null,
      };

    case "complete":
      if (
        value.commitConfirmed !== true ||
        value.scanCompleted !== true ||
        value.processed !== 0 ||
        value.nextPageToken !== null
      ) return reject();

      return {
        processed: 0,
        nextPageToken: null,
      };

    default:
      return reject();
  }
}

/** Treat only an exact, restricted, bounded stage receipt as a worker
 * summary. A malformed or uncertain receipt never establishes completion. */
function confirmedReplyOutcome(runId:string,input:unknown) {
  const reject=():never=>{throw new Error("CAMPAIGN_REPLY_STAGE_RECEIPT_UNCONFIRMED");};
  const restricted=["replyAuthorized","notificationAuthorized","transmissionAuthorized","ownershipReleaseAllowed","automaticRetryAllowed"];
  const fields=["campaignRunId","status","outcomeCode","sent","review","errors",...restricted];
  if (!input || typeof input!=="object" || Array.isArray(input) || !Object.isFrozen(input) ||
      Reflect.ownKeys(input).length!==fields.length || !fields.every(key=>{
        const d=Object.getOwnPropertyDescriptor(input,key);
        return !!d && d.enumerable && "value" in d;
      })) return reject();
  const v=input as Record<string,unknown>;
  if (v.campaignRunId!==runId || !restricted.every(k=>v[k]===false) ||
      (v.sent!==0 && v.sent!==1) || Object.is(v.sent,-0) ||
      (v.review!==0 && v.review!==1) || Object.is(v.review,-0) ||
      (v.errors!==0 && v.errors!==1) || Object.is(v.errors,-0)) return reject();
  const ok=v.review===0 && v.errors===0;
  if (v.status==="none" && ok && v.sent===0 &&
      typeof v.outcomeCode==="string" &&
      ["CAMPAIGN_NOT_ACTIVE","CAMPAIGN_REPLIES_NOT_AUTHORIZED","CAMPAIGN_NO_ELIGIBLE_REPLY"].includes(v.outcomeCode)) return {sent:0,review:0,errors:0,confirmed:true};
  if (v.status==="completed" && ok &&
      ((v.outcomeCode==="CAMPAIGN_REPLY_SENT" && v.sent===1) ||
       ((v.outcomeCode==="CAMPAIGN_REPLY_SUPPRESSED" || v.outcomeCode==="CAMPAIGN_REPLY_ALREADY_ANSWERED") && v.sent===0))) return {sent:v.sent,review:0,errors:0,confirmed:true};
  if (v.status==="review" && v.review===1 &&
      ((v.outcomeCode==="CAMPAIGN_REPLY_REVIEW_REQUIRED" && v.sent===0 && v.errors===0) ||
       (v.outcomeCode==="CAMPAIGN_REPLY_STAGE_UNCONFIRMED" && v.errors===1))) return {sent:v.sent,review:1,errors:v.errors,confirmed:false};
  return reject();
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
  // Default remains the old fail-closed integration interlock. A malformed
  // flag never opts into campaign work, nor falls back into pilot mode.
  const replyIntegration = process.env.SKIPPER_CAMPAIGN_REPLY_STAGE_ENABLED;
  const replyStageSelected = replyIntegration === "true";
  let confirmedCampaignReplyStage = false;

  function selectedModeEnabled(): boolean {
    return (
      mode !== "blocked" &&
      readSkipperCommercialExecutionMode() === mode &&
      executionEnabled() &&
      process.env.SKIPPER_CAMPAIGN_REPLY_STAGE_ENABLED === replyIntegration &&
      (replyIntegration === undefined || replyIntegration === "false" || replyStageSelected) &&
      (mode === "campaign"
        ? campaignRegistrationEnabled() && (!replyStageSelected || campaignReplyStageConfigured())
        : !replyStageSelected)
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

  // The live consent-only deployment cannot acquire a scheduler lock until
  // the approved production schema is complete and a current campaign exists.
  // Legacy/pilot execution is never permitted in this production mode.
  if (process.env.VERCEL_ENV === "production" &&
      process.env.SKIPPER_REGISTRATION_CONSENT_ONLY_ENABLED === "true") {
    if (mode !== "campaign") return { status: "disabled" as const };
    const { productionCampaignExecutionReady } = await import("./skipper-production-campaign-schema");
    if (!await productionCampaignExecutionReady(signal)) return { status: "disabled" as const };
  }

  const runId = await acquireSkipperCommercialExecution(signal);

  if (!runId) {
    // Recovery is a separate incoming-only transaction, not a retry or
    // an alternative provider route. A later scheduler invocation must
    // acquire ownership and perform the normal full reconciliation.
    if (mode === "campaign" && selectedModeEnabled() &&
        process.env.SKIPPER_CAMPAIGN_INCOMING_RECOVERY_ENABLED === "true") {
      const { recoverSkipperInterruptedIncomingScan } = await import("./skipper-campaign-incoming-scan-recovery");
      if (await recoverSkipperInterruptedIncomingScan(signal)) {
        return { status: "busy" as const, incomingScanRecovered: true as const };
      }
    }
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
        // Campaign synchronization uses its own durable
        // checkpoint workflow. Never substitute pilot storage.
        syncSignal.throwIfAborted();

        const incoming =
          await runSkipperCampaignIncomingScanStage(
            runId,
            syncSignal
          );

        syncSignal.throwIfAborted();

        // Ownership and execution mode must still be
        // current before accepting the stage outcome.
        await assertOwnership();

        syncSignal.throwIfAborted();

        return confirmedIncomingOutcome(
          runId,
          incoming
        );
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
        // Never substitute the pilot worker. Until explicitly enabled,
        // keep the existing integration-pending deferral below.
        if (!replyStageSelected) return {sent:0,review:0,errors:0};
        const receipt = await runSkipperCampaignReplyStage(runId,workerSignal);
        const outcome = confirmedReplyOutcome(runId,receipt);
        // A successful stage still does not grant release authority.
        // The finalizer independently reconciles every unresolved attempt,
        // scan and processing/review claim before releasing the scheduler.
        if (outcome.confirmed) {
          try {
            workerSignal.throwIfAborted();
            await assertOwnership();
            workerSignal.throwIfAborted();
            confirmedCampaignReplyStage = true;
          } catch {
            // Preserve a positively accounted count but force review.
            return {sent:outcome.sent,review:1,errors:1};
          }
        }
        return {sent:outcome.sent,review:outcome.review,errors:outcome.errors};
      }

      return runSkipperIncomingReplyWorker(
        workerSignal
      );
    },
  });

  // A completed scan and registration stage alone do not establish
  // completed correspondence execution. Retain the prior interlock unless
  // the independently gated campaign reply stage actually completed.
  if (
    mode === "campaign" && !confirmedCampaignReplyStage &&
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

