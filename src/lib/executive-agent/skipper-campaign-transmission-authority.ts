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

export type SkipperCampaignTransmissionAuthority =
  Readonly<{
    campaignRequestId: string;
    authorityGeneration: string;
    registrationClaimId: string;
    adminUserId: number;
    approvalId: string;
    memberId: number;
    recipientEmail: string;
  }>;

export function isSkipperCampaignTransmissionAuthority(
  value: unknown
): value is SkipperCampaignTransmissionAuthority {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) return false;

  const evidence =
    value as Record<string, unknown>;

  const {
    campaignRequestId,
    authorityGeneration,
    registrationClaimId,
    adminUserId,
    approvalId,
    memberId,
    recipientEmail,
  } = evidence;

  return (
    isSkipperAuthorityGeneration(campaignRequestId) &&
    isSkipperAuthorityGeneration(authorityGeneration) &&
    isSkipperAuthorityGeneration(registrationClaimId) &&
    campaignRequestId !== authorityGeneration &&
    campaignRequestId !== registrationClaimId &&
    authorityGeneration !== registrationClaimId &&
    typeof adminUserId === "number" &&
    Number.isSafeInteger(adminUserId) &&
    adminUserId > 0 &&
    adminUserId <= 2147483647 &&
    typeof memberId === "number" &&
    Number.isSafeInteger(memberId) &&
    memberId > 0 &&
    approvalId === "standing-" + registrationClaimId &&
    typeof recipientEmail === "string" &&
    recipientEmail.length >= 3 &&
    recipientEmail.length <= 254 &&
    recipientEmail === recipientEmail.trim().toLowerCase() &&
    /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/
      .test(recipientEmail) &&
    !/[\x00-\x1f\x7f]/.test(recipientEmail)
  );
}

/**
 * Revalidate exact persisted campaign authority.
 *
 * This adapter never grants authority, sends email,
 * creates reservations or falls back to another mode.
 */
export async function verifySkipperCampaignTransmissionAuthority(
  input: SkipperCampaignTransmissionAuthority,
  signal?: AbortSignal
): Promise<SkipperCampaignTransmissionAuthority | null> {
  signal?.throwIfAborted();

  if (
    !campaignRegistrationEnabled() ||
    !isSkipperCampaignTransmissionAuthority(input)
  ) return null;

  const reviewed = Object.freeze({
    campaignRequestId: input.campaignRequestId,
    authorityGeneration: input.authorityGeneration,
    registrationClaimId: input.registrationClaimId,
    adminUserId: input.adminUserId,
    approvalId: input.approvalId,
    memberId: input.memberId,
    recipientEmail: input.recipientEmail,
  });

  if (
    !isSkipperCampaignTransmissionAuthority(reviewed)
  ) return null;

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
    persisted.campaignRequestId !== reviewed.campaignRequestId ||
    persisted.authorityGeneration !== reviewed.authorityGeneration ||
    persisted.claimId !== reviewed.registrationClaimId ||
    persisted.authorizedBy !== reviewed.adminUserId ||
    persisted.memberId !== reviewed.memberId ||
    persisted.recipientEmail !== reviewed.recipientEmail
  ) return null;

  return reviewed;
}
