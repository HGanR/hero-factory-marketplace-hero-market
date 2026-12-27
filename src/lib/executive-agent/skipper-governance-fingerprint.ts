import "server-only";

import {
  createHash,
  timingSafeEqual
} from "node:crypto";

import {
  isSkipperAuthorityGeneration
} from "./skipper-authority-generation";

import {
  snapshotSkipperCampaignScope,
  campaignPermissionRecord,
  type SkipperCampaignScope
} from "./skipper-campaign-scope";

export { campaignPermissionRecord, matchesStoredCampaignPermission, matchesSkipperCampaignScope, validateSkipperCampaignScope } from "./skipper-campaign-scope";

export type GovernanceFingerprintInput = {
  requestId: string;
  adminUserId: number;
  workflow: "registration_outreach" | "incoming_reply";
  action: "grant" | "suspend" | "resume" | "revoke";
  rationale: string;
  humanConfirmed: boolean;
  expectedAuthorityGeneration: string | null;
  durationHours?: number;
  campaignScope?: SkipperCampaignScope;
};

/** Capture before any asynchronous boundary; spreading cannot erase an
 * inherited or hidden consultation capability or invoke a scope getter. */
export function snapshotGovernanceFingerprintInput(
  input: GovernanceFingerprintInput
): Readonly<GovernanceFingerprintInput> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("INVALID_GOVERNANCE_REQUEST");
  }
  const descriptor = Object.getOwnPropertyDescriptor(input, "campaignScope");
  if ((!descriptor && "campaignScope" in input) ||
      (descriptor && (!descriptor.enumerable || !("value" in descriptor)))) {
    throw new Error("INVALID_CAMPAIGN_SCOPE");
  }
  const scope = descriptor?.value === undefined
    ? undefined
    : snapshotSkipperCampaignScope(descriptor.value);
  return Object.freeze({
    ...input,
    ...(scope !== undefined ? { campaignScope: scope } : {})
  });
}

export function isGovernanceRequestId(
  value: unknown
): value is string {
  return isSkipperAuthorityGeneration(value);
}

export function isGovernanceFingerprint(
  value: unknown
): value is string {
  return (
    typeof value === "string" &&
    value.length === 64 &&
    /^[0-9a-f]{64}$/.test(value)
  );
}

export function createGovernanceFingerprint(
  input: GovernanceFingerprintInput
): string {
  const reviewed = snapshotGovernanceFingerprintInput(input);

  const {
    requestId,
    adminUserId,
    workflow,
    action,
    rationale,
    humanConfirmed,
    expectedAuthorityGeneration,
    durationHours,
    campaignScope
  } = reviewed;

  if (!isGovernanceRequestId(requestId)) {
    throw new Error("INVALID_REQUEST_ID");
  }

  if (
    !Number.isSafeInteger(adminUserId) ||
    adminUserId <= 0 ||
    adminUserId > 2147483647
  ) {
    throw new Error("INVALID_ADMINISTRATOR");
  }

  if (
    workflow !== "registration_outreach" &&
    workflow !== "incoming_reply"
  ) {
    throw new Error("INVALID_WORKFLOW");
  }

  if (
    action !== "grant" &&
    action !== "suspend" &&
    action !== "resume" &&
    action !== "revoke"
  ) {
    throw new Error("INVALID_ACTION");
  }

  if (humanConfirmed !== true) {
    throw new Error("HUMAN_CONFIRMATION_REQUIRED");
  }

  const reason =
    typeof rationale === "string"
      ? rationale.trim()
      : "";

  if (
    reason.length < 10 ||
    reason.length > 1000 ||
    /[\x00-\x1f\x7f]/.test(reason)
  ) {
    throw new Error("INVALID_RATIONALE");
  }

  if (
    expectedAuthorityGeneration !== null &&
    !isSkipperAuthorityGeneration(
      expectedAuthorityGeneration
    )
  ) {
    throw new Error("INVALID_EXPECTED_GENERATION");
  }

  if (
    action !== "grant" &&
    expectedAuthorityGeneration === null
  ) {
    throw new Error("EXPECTED_GENERATION_REQUIRED");
  }

  if (action === "grant") {
    if (
      typeof durationHours !== "number" ||
      !Number.isSafeInteger(durationHours) ||
      durationHours < 1 ||
      durationHours > 720
    ) {
      throw new Error("INVALID_DURATION");
    }
  } else if (durationHours !== undefined) {
    throw new Error("UNEXPECTED_DURATION");
  }

  if (campaignScope !== undefined) {
    if (
      action !== "grant" ||
      workflow !== "registration_outreach" ||
      campaignScope.durationHours !== durationHours
    ) {
      throw new Error("INVALID_CAMPAIGN_SCOPE");
    }

    const permission = campaignPermissionRecord(campaignScope);
    const canonical = JSON.stringify([
      permission.fingerprintVersion === 3
        ? "skipper-governance-request-v3" : "skipper-governance-request-v2",
      requestId,
      adminUserId,
      workflow,
      action,
      reason,
      true,
      expectedAuthorityGeneration,
      durationHours,
      campaignScope.audience,
      campaignScope.replies,
      campaignScope.notify,
      ...(permission.fingerprintVersion === 3 ? [campaignScope.specialistConsultation] : [])
    ]);

    return createHash("sha256")
      .update(canonical, "utf8")
      .digest("hex");
  }

  const canonical = JSON.stringify([
    "skipper-governance-request-v1",
    requestId,
    adminUserId,
    workflow,
    action,
    reason,
    true,
    expectedAuthorityGeneration,
    durationHours ?? null
  ]);

  return createHash("sha256")
    .update(canonical, "utf8")
    .digest("hex");
}

export function matchesGovernanceFingerprint(
  expected: unknown,
  persisted: unknown
): boolean {
  if (
    !isGovernanceFingerprint(expected) ||
    !isGovernanceFingerprint(persisted)
  ) {
    return false;
  }

  return timingSafeEqual(
    Buffer.from(expected, "hex"),
    Buffer.from(persisted, "hex")
  );
}
