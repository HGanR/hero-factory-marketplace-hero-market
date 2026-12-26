import "server-only";

import {
  isSkipperAuthorityGeneration,
} from "./skipper-authority-generation";

import {
  campaignRegistrationEnabled,
} from "./skipper-campaign-registration-claim";

import {
  revalidateSkipperCampaignClaim,
} from "./skipper-campaign-claim-revalidation";

import {
  isSkipperCampaignTransmissionAuthority,
  type SkipperCampaignTransmissionAuthority,
} from "./skipper-campaign-transmission-authority";

export type SkipperCampaignActiveTransmissionAuthority =
  Readonly<
    SkipperCampaignTransmissionAuthority & {
      campaignRunId: string;
    }
  >;

const ACTIVE_AUTHORITY_FIELDS = [
  "campaignRunId",
  "campaignRequestId",
  "authorityGeneration",
  "registrationClaimId",
  "adminUserId",
  "approvalId",
  "memberId",
  "recipientEmail",
] as const;

/**
 * Normalize exact active authority evidence.
 *
 * Reject inherited fields, accessors, unexpected fields,
 * malformed identities and execution identity collisions.
 *
 * This function does not establish persisted ownership.
 */
function normalizeActiveAuthority(
  input: unknown
): SkipperCampaignActiveTransmissionAuthority | null {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) return null;

  const prototype = Object.getPrototypeOf(input);

  if (
    prototype !== Object.prototype &&
    prototype !== null
  ) return null;

  const keys = Reflect.ownKeys(input);

  if (keys.length !== ACTIVE_AUTHORITY_FIELDS.length) {
    return null;
  }

  const descriptors =
    Object.getOwnPropertyDescriptors(input);

  const reviewed: Record<string, unknown> =
    Object.create(null);

  for (const key of ACTIVE_AUTHORITY_FIELDS) {
    const descriptor = descriptors[key];

    if (
      !descriptor ||
      descriptor.enumerable !== true ||
      !Object.prototype.hasOwnProperty.call(
        descriptor,
        "value"
      )
    ) return null;

    reviewed[key] = descriptor.value;
  }

  const campaignRunId = reviewed.campaignRunId;

  if (!isSkipperAuthorityGeneration(campaignRunId)) {
    return null;
  }

  if (
    !isSkipperCampaignTransmissionAuthority(reviewed) ||
    campaignRunId === reviewed.campaignRequestId ||
    campaignRunId === reviewed.authorityGeneration ||
    campaignRunId === reviewed.registrationClaimId
  ) return null;

  return Object.freeze({
    campaignRunId,
    campaignRequestId: reviewed.campaignRequestId,
    authorityGeneration: reviewed.authorityGeneration,
    registrationClaimId: reviewed.registrationClaimId,
    adminUserId: reviewed.adminUserId,
    approvalId: reviewed.approvalId,
    memberId: reviewed.memberId,
    recipientEmail: reviewed.recipientEmail,
  });
}

export {
  normalizeActiveAuthority as
    normalizeSkipperCampaignActiveTransmissionAuthority,
};

export function isSkipperCampaignActiveTransmissionAuthority(
  input: unknown
): input is SkipperCampaignActiveTransmissionAuthority {
  return normalizeActiveAuthority(input) !== null;
}

/**
 * Revalidate exact active campaign execution ownership.
 *
 * The caller's expected execution identity must match
 * the persisted claim and current scheduler ownership.
 *
 * Advisory verification only:
 * - No transaction lock is retained.
 * - No reservation or transmission is authorized here.
 * - No historical recovery authority is granted.
 * - No mutation, fallback or automatic retry occurs.
 *
 * Reservation and transmission boundaries must
 * independently enforce the required execution fence.
 */
export async function
verifySkipperCampaignActiveTransmissionAuthority(
  input: SkipperCampaignActiveTransmissionAuthority,
  signal?: AbortSignal
): Promise<SkipperCampaignActiveTransmissionAuthority | null> {
  signal?.throwIfAborted();

  if (!campaignRegistrationEnabled()) {
    return null;
  }

  const reviewed = normalizeActiveAuthority(input);

  if (!reviewed) return null;

  signal?.throwIfAborted();

  const persisted =
    await revalidateSkipperCampaignClaim(
      reviewed.memberId,
      reviewed.recipientEmail,
      reviewed.registrationClaimId,
      signal
    );

  signal?.throwIfAborted();

  if (
    !campaignRegistrationEnabled() ||
    !persisted ||
    persisted.campaignRunId !== reviewed.campaignRunId ||
    persisted.campaignRequestId !== reviewed.campaignRequestId ||
    persisted.authorityGeneration !== reviewed.authorityGeneration ||
    persisted.claimId !== reviewed.registrationClaimId ||
    persisted.authorizedBy !== reviewed.adminUserId ||
    persisted.memberId !== reviewed.memberId ||
    persisted.recipientEmail !== reviewed.recipientEmail
  ) return null;

  return reviewed;
}
