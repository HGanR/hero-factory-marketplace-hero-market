import "server-only";

import { createHash } from "node:crypto";

import {
  isSkipperAuthorityGeneration,
} from "./skipper-authority-generation";

import {
  campaignRegistrationEnabled,
  claimSkipperCampaignRegistration,
} from "./skipper-campaign-registration-claim";

import {
  listSkipperCampaignCandidates,
  type SkipperCampaignCandidate,
} from "./skipper-campaign-registration-candidates";

import {
  normalizeSkipperCampaignActiveTransmissionAuthority,
} from "./skipper-campaign-active-transmission-authority";

import {
  executeSkipperCampaignSingleTransmission,
} from "./skipper-campaign-single-transmission";

export type SkipperCampaignDeliverySummary =
  Readonly<{
    discovered: number;
    blocked: number;
    sent: number;
    review: number;
  }>;

const MAX_CANDIDATES = 10;

function deliveryEnabled(): boolean {
  return campaignRegistrationEnabled() &&
    process.env.SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED
      === "true";
}

/**
 * Normalize a complete bounded candidate batch before
 * any registration claim mutation.
 */

function reviewCandidates(
  input: unknown,
  campaignRequestId: string
): readonly SkipperCampaignCandidate[] {
  if (
    !Array.isArray(input) ||
    input.length > MAX_CANDIDATES
  ) {
    throw new Error(
      "CAMPAIGN_DELIVERY_CANDIDATES_INVALID"
    );
  }

  const candidates: SkipperCampaignCandidate[] = [];

  const members = new Set<number>();
  const recipients = new Set<string>();

  for (const value of input) {
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      Reflect.ownKeys(value).length !== 3
    ) {
      throw new Error(
        "CAMPAIGN_DELIVERY_CANDIDATE_INVALID"
      );
    }

    const snapshot: Record<string, unknown> =
      Object.create(null);

    for (const field of [
      "campaignRequestId",
      "memberId",
      "recipientEmail"
    ]) {
      const descriptor =
        Object.getOwnPropertyDescriptor(
          value, field
        );

      if (
        !descriptor ||
        !descriptor.enumerable ||
        !Object.prototype.hasOwnProperty.call(
          descriptor, "value"
        )
      ) {
        throw new Error(
          "CAMPAIGN_DELIVERY_CANDIDATE_INVALID"
        );
      }

      snapshot[field] = descriptor.value;
    }

    const memberId = snapshot.memberId;
    const recipientEmail = snapshot.recipientEmail;

    if (
      snapshot.campaignRequestId !== campaignRequestId ||

      typeof memberId !== "number" ||
      !Number.isSafeInteger(memberId) ||
      memberId <= 0 ||

      typeof recipientEmail !== "string" ||
      recipientEmail.length < 3 ||
      recipientEmail.length > 254 ||
      recipientEmail !==
        recipientEmail.trim().toLowerCase() ||

      !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,63}$/
        .test(recipientEmail)
    ) {
      throw new Error(
        "CAMPAIGN_DELIVERY_CANDIDATE_INVALID"
      );
    }

    if (
      members.has(memberId) ||
      recipients.has(recipientEmail)
    ) {
      throw new Error(
        "CAMPAIGN_DELIVERY_CANDIDATE_DUPLICATE"
      );
    }

    members.add(memberId);
    recipients.add(recipientEmail);

    candidates.push(Object.freeze({
      campaignRequestId,
      memberId,
      recipientEmail,
    }));
  }

  return Object.freeze(candidates);
}

/**
 * Dedicated campaign registration delivery worker.
 *
 * The caller supplies only persistent execution, campaign,
 * selected authority generation and executive identities,
 * never recipients or message text.
 *
 * Candidates originate from persisted campaign discovery.
 * Every recipient requires an execution-bound claim.
 *
 * At most one successfully claimed recipient may reach
 * the provider coordinator per invocation.
 *
 * Null or uncertain outcomes after claiming are review
 * outcomes, not permission to retry or reset a claim.
 *
 * No pilot fallback, legacy authority, independent
 * provider requests, queue reset or ownership release.
 *
 * This module is not connected to the scheduler until
 * the integration and isolated release are validated.
 */
export async function deliverSkipperCampaignRegistration(
  runId: string,
  campaignRequestId: string,
  expectedAuthorityGeneration: string,
  expectedAuthorizedBy: number,
  signal?: AbortSignal
): Promise<SkipperCampaignDeliverySummary> {
  signal?.throwIfAborted();

  const summary = {
    discovered: 0,
    blocked: 0,
    sent: 0,
    review: 0,
  };

  const finish = (): SkipperCampaignDeliverySummary =>
    Object.freeze({ ...summary });

  if (!deliveryEnabled()) return finish();

  if (
    !isSkipperAuthorityGeneration(runId) ||
    !isSkipperAuthorityGeneration(campaignRequestId) ||
    !isSkipperAuthorityGeneration(
      expectedAuthorityGeneration
    ) ||
    runId === campaignRequestId ||
    runId === expectedAuthorityGeneration ||
    campaignRequestId === expectedAuthorityGeneration ||
    !Number.isSafeInteger(expectedAuthorizedBy) ||
    expectedAuthorizedBy <= 0 ||
    expectedAuthorizedBy > 2147483647
  ) {
    throw new Error(
      "CAMPAIGN_DELIVERY_IDENTITY_INVALID"
    );
  }

  const discovered =
    await listSkipperCampaignCandidates(
      campaignRequestId,
      expectedAuthorityGeneration,
      expectedAuthorizedBy,
      signal
    );

  signal?.throwIfAborted();

  if (!deliveryEnabled()) return finish();

  const candidates = reviewCandidates(
    discovered,
    campaignRequestId
  );

  summary.discovered = candidates.length;

  for (const candidate of candidates) {
    signal?.throwIfAborted();

    if (!deliveryEnabled()) return finish();

    let claim;

    try {
      claim = await claimSkipperCampaignRegistration(
        runId,
        campaignRequestId,
        candidate.memberId,
        candidate.recipientEmail,
        expectedAuthorityGeneration,
        expectedAuthorizedBy,
        signal
      );
    } catch {
      // Claim commit may be uncertain.
      // The scheduler must enter review rather than
      // continue selecting other recipients.

      summary.review++;
      return finish();
    }

    if (!claim) {
      summary.blocked++;

      signal?.throwIfAborted();

      if (!deliveryEnabled()) return finish();

      continue;
    }

    // Once a claim exists, never continue to another
    // candidate unless a future execution is allowed
    // by the persistent reconciliation safeguards.

    try {
      signal?.throwIfAborted();

      if (!deliveryEnabled()) {
        throw new Error(
          "CAMPAIGN_DELIVERY_DISABLED"
        );
      }

      if (
        claim.campaignRunId !== runId ||
        claim.campaignRequestId !== campaignRequestId ||
        claim.authorityGeneration !== expectedAuthorityGeneration ||
        claim.authorizedBy !== expectedAuthorizedBy ||
        claim.memberId !== candidate.memberId ||
        claim.recipientEmail !== candidate.recipientEmail
      ) {
        throw new Error(
          "CAMPAIGN_DELIVERY_CLAIM_MISMATCH"
        );
      }

      const authority =
        normalizeSkipperCampaignActiveTransmissionAuthority({
          campaignRunId: runId,
          campaignRequestId,
          authorityGeneration:
            expectedAuthorityGeneration,
          registrationClaimId: claim.claimId,
          adminUserId: expectedAuthorizedBy,
          approvalId: "standing-" + claim.claimId,
          memberId: candidate.memberId,
          recipientEmail: candidate.recipientEmail,
        });

      if (
        !authority ||
        authority.campaignRunId !== runId ||
        authority.campaignRequestId !== campaignRequestId ||
        authority.authorityGeneration !== expectedAuthorityGeneration ||
        authority.adminUserId !== expectedAuthorizedBy ||
        authority.registrationClaimId !== claim.claimId ||
        authority.approvalId !== "standing-" + claim.claimId ||
        authority.memberId !== candidate.memberId ||
        authority.recipientEmail !== candidate.recipientEmail
      ) {
        throw new Error(
          "CAMPAIGN_DELIVERY_CLAIM_INVALID"
        );
      }

      const result =
        await executeSkipperCampaignSingleTransmission(
          authority,
          signal
        );

      const expectedReservationId =
        "skipper-" + createHash("sha256")
          .update(JSON.stringify([
            candidate.memberId,
            "initial"
          ]))
          .digest("hex");

      if (
        !result ||

        result.reservationId !== expectedReservationId ||
        result.campaignRunId !== runId ||
        result.campaignRequestId !== campaignRequestId ||
        result.authorityGeneration !==
          authority.authorityGeneration ||
        result.registrationClaimId !==
          authority.registrationClaimId ||
        result.memberId !== authority.memberId ||

        typeof result.attemptId !== "string" ||
        !isSkipperAuthorityGeneration(result.attemptId) ||
        result.attemptId === runId ||
        result.attemptId === campaignRequestId ||
        result.attemptId === authority.authorityGeneration ||
        result.attemptId === authority.registrationClaimId ||

        typeof result.messageDigest !== "string" ||
        !/^[a-f0-9]{64}$/.test(result.messageDigest) ||

        typeof result.providerMessageId !== "string" ||
        !/^[A-Za-z0-9_-]{1,191}$/.test(
          result.providerMessageId
        ) ||

        typeof result.providerThreadId !== "string" ||
        !/^[A-Za-z0-9_-]{1,191}$/.test(
          result.providerThreadId
        ) ||

        result.journalVersion !== 1 ||
        result.campaignMetadataVersion !== 2 ||

        result.attemptStatus !== "provider_accepted" ||
        result.notificationStatus !== "SENT" ||
        result.queueStatus !== "sent" ||

        result.commitConfirmed !== true ||
        result.transmissionAuthorized !== false ||
        result.automaticRetryAllowed !== false ||
        result.ownershipReleaseAllowed !== false
      ) {
        throw new Error(
          "CAMPAIGN_DELIVERY_COMPLETION_UNCONFIRMED"
        );
      }

      // Count only committed provider acceptance.
      // This does not establish delivery to the recipient.

      summary.sent++;
      return finish();

    } catch {
      // Preserve the campaign claim, reservation and
      // attempt evidence in their existing durable states.
      //
      // Do not invoke the legacy review adapter.
      // Do not rewind a processing claim.
      // The scheduler stores the review outcome and holds
      // ownership until reconciliation is authorized.

      summary.review++;
      return finish();
    }
  }

  return finish();
}
