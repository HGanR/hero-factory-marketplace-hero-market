import "server-only";

import {
  isSkipperAuthorityGeneration,
} from "./skipper-authority-generation";

import {
  campaignRegistrationEnabled,
} from "./skipper-campaign-registration-claim";

import {
  selectSkipperActiveRegistrationCampaign,
  type SkipperActiveRegistrationSelection,
} from "./skipper-campaign-active-registration-selection";

import {
  deliverSkipperCampaignRegistration,
  type SkipperCampaignDeliverySummary,
} from "./skipper-campaign-registration-delivery";

export type SkipperCommercialExecutionMode =
  | "pilot"
  | "campaign"
  | "blocked";

/**
 * Resolve configuration without selecting recipients,
 * acquiring ownership or granting execution authority.
 *
 * Partial or malformed activation is blocked.
 * It must never silently become pilot execution.
 */
export function readSkipperCommercialExecutionMode():
  SkipperCommercialExecutionMode {
  const campaign =
    process.env.SKIPPER_PENDING_CAMPAIGN_EXECUTION_ENABLED;

  const provider =
    process.env.SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED;

  const explicitlyOff = (
    value: string | undefined
  ): boolean =>
    value === undefined || value === "false";

  if (
    explicitlyOff(campaign) &&
    explicitlyOff(provider)
  ) {
    return "pilot";
  }

  if (
    campaign === "true" &&
    provider === "true"
  ) {
    return "campaign";
  }

  return "blocked";
}

export type SkipperCampaignRegistrationStageResult =
  Readonly<{
    status: "none" | "completed" | "review";
    outcomeCode: string;
    discovered: number;
    blocked: number;
    sent: number;
    review: number;
  }>;

const MAX_CANDIDATES = 10;

const EMPTY_COUNTS = Object.freeze({
  discovered: 0,
  blocked: 0,
  sent: 0,
  review: 0,
});

function campaignModeEnabled(): boolean {
  return (
    readSkipperCommercialExecutionMode() === "campaign" &&
    campaignRegistrationEnabled()
  );
}

function reviewResult(
  outcomeCode: string,
  counts: SkipperCampaignDeliverySummary = EMPTY_COUNTS
): SkipperCampaignRegistrationStageResult {
  return Object.freeze({
    status: "review" as const,
    outcomeCode,
    discovered: counts.discovered,
    blocked: counts.blocked,
    sent: counts.sent,
    review: 1,
  });
}

function validSelection(
  selection: SkipperActiveRegistrationSelection,
  runId: string
): boolean {
  return (
    selection.status === "selected" &&
    selection.campaignRunId === runId &&

    isSkipperAuthorityGeneration(
      selection.campaignRequestId
    ) &&
    isSkipperAuthorityGeneration(
      selection.authorityGeneration
    ) &&

    selection.campaignRequestId !== runId &&
    selection.authorityGeneration !== runId &&
    selection.campaignRequestId !==
      selection.authorityGeneration &&

    Number.isSafeInteger(selection.authorizedBy) &&
    selection.authorizedBy > 0 &&
    selection.authorizedBy <= 2147483647 &&

    selection.selectionOnly === true &&
    selection.transmissionAuthorized === false &&
    selection.recoveryAuthorized === false &&
    selection.ownershipReleaseAllowed === false
  );
}

function reviewDeliverySummary(
  value: unknown
): SkipperCampaignDeliverySummary | null {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Reflect.ownKeys(value).length !== 4
  ) return null;

  const snapshot: Record<string, number> =
    Object.create(null);

  for (const field of [
    "discovered",
    "blocked",
    "sent",
    "review",
  ]) {
    const descriptor =
      Object.getOwnPropertyDescriptor(
        value,
        field
      );

    if (
      !descriptor ||
      !descriptor.enumerable ||
      !Object.prototype.hasOwnProperty.call(
        descriptor, "value"
      ) ||
      typeof descriptor.value !== "number" ||
      !Number.isSafeInteger(descriptor.value) ||
      descriptor.value < 0
    ) return null;

    snapshot[field] = descriptor.value;
  }

  const {
    discovered,
    blocked,
    sent,
    review,
  } = snapshot;

  if (
    discovered > MAX_CANDIDATES ||
    blocked > discovered ||
    sent > 1 ||
    review > 1 ||
    sent + review > 1 ||
    blocked + sent + review > discovered
  ) return null;

  return Object.freeze({
    discovered,
    blocked,
    sent,
    review,
  });
}

/**
 * Isolated campaign-only registration stage.
 *
 * The supplied execution must already own the persistent
 * scheduler and be in the registration_outreach stage.
 *
 * Selection independently verifies transaction-bound
 * scheduler ownership. The delivery worker receives the
 * exact selected campaign, generation and executive.
 *
 * No pilot fallback, direct provider request, retry,
 * ownership release or independent scheduler execution.
 *
 * Not connected to the commercial scheduler.
 */
export async function runSkipperCampaignRegistrationStage(
  runId: string,
  signal?: AbortSignal
): Promise<SkipperCampaignRegistrationStageResult> {
  signal?.throwIfAborted();

  if (
    !campaignModeEnabled() ||
    !isSkipperAuthorityGeneration(runId)
  ) {
    return reviewResult(
      "CAMPAIGN_STAGE_UNAVAILABLE"
    );
  }

  let selection: SkipperActiveRegistrationSelection;

  try {
    selection =
      await selectSkipperActiveRegistrationCampaign(
        runId,
        signal
      );

    if (
      signal?.aborted ||
      !campaignModeEnabled()
    ) {
      return reviewResult(
        "CAMPAIGN_SELECTION_INTERRUPTED"
      );
    }

    if (
      selection.status === "none"
    ) {
      if (
        Reflect.ownKeys(selection).length !== 1
      ) {
        return reviewResult(
          "CAMPAIGN_SELECTION_INVALID"
        );
      }

      return Object.freeze({
        status: "none" as const,
        outcomeCode: "CAMPAIGN_NOT_ACTIVE",
        ...EMPTY_COUNTS,
      });
    }

    if (
      selection.status !== "selected" ||
      !validSelection(selection, runId)
    ) {
      return reviewResult(
        "CAMPAIGN_SELECTION_UNVERIFIED"
      );
    }

  } catch {
    return reviewResult(
      "CAMPAIGN_SELECTION_UNAVAILABLE"
    );
  }

  let summary: SkipperCampaignDeliverySummary | null;

  try {
    if (
      signal?.aborted ||
      !campaignModeEnabled()
    ) {
      return reviewResult(
        "CAMPAIGN_STAGE_INTERRUPTED"
      );
    }

    const result =
      await deliverSkipperCampaignRegistration(
        runId,
        selection.campaignRequestId,
        selection.authorityGeneration,
        selection.authorizedBy,
        signal
      );

    summary = reviewDeliverySummary(result);

  } catch {
    // An unknown worker outcome cannot authorize a retry.
    return reviewResult(
      "CAMPAIGN_WORKER_OUTCOME_UNCONFIRMED"
    );
  }

  if (!summary) {
    return reviewResult(
      "CAMPAIGN_WORKER_SUMMARY_INVALID"
    );
  }

  if (
    signal?.aborted ||
    !campaignModeEnabled()
  ) {
    // Preserve any positively confirmed provider
    // acceptance count while retaining review.
    return reviewResult(
      "CAMPAIGN_STAGE_INTERRUPTED",
      summary
    );
  }

  if (summary.review > 0) {
    return reviewResult(
      "CAMPAIGN_WORKER_REVIEW_REQUIRED",
      summary
    );
  }

  return Object.freeze({
    status: "completed" as const,
    outcomeCode: "CAMPAIGN_REGISTRATION_COMPLETED",
    ...summary,
  });
}
