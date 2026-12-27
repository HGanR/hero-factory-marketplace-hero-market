import "server-only";
import type { CampaignReplyCommittedClaim } from "./skipper-campaign-reply-locked-content";
import { screenSkipperCampaignReplyClaim, markSkipperCampaignReplyForReview } from "./skipper-campaign-reply-disposition";
import { draftSkipperCampaignReply } from "./skipper-campaign-reply-draft";

type Claim = CampaignReplyCommittedClaim;
type Disposition = Awaited<ReturnType<typeof screenSkipperCampaignReplyClaim>>;
function reject(): never { throw new Error("CAMPAIGN_REPLY_PREPARATION_UNCONFIRMED"); }
function verify(claim: Claim, receipt: Disposition) {
  if (!Object.isFrozen(receipt) || receipt.claimId !== claim.claimId ||
      receipt.incomingId !== claim.incomingId || receipt.executionRunId !== claim.executionRunId ||
      receipt.campaignRequestId !== claim.campaignRequestId ||
      receipt.authorityGeneration !== claim.authorityGeneration || receipt.memberId !== claim.memberId ||
      receipt.commitConfirmed !== true || receipt.transmissionAuthorized !== false ||
      receipt.draftAuthorized !== false || receipt.replyAuthorized !== false ||
      receipt.delegationAuthorized !== false || receipt.notificationAuthorized !== false ||
      receipt.ownershipReleaseAllowed !== false || receipt.automaticRetryAllowed !== false ||
      receipt.queueCompleted !== (receipt.status !== "draft_pending") ||
      receipt.suppressionPersisted !== (receipt.status === "suppressed")) return reject();
}

/** Compose the pre-provider lifecycle, without connecting the scheduler.
 * Persist opt-outs even if the AI provider is disabled. A draft failure
 * is never a send failure: no provider has been contacted by this module
 * for delivery. Before recording review, independently re-read the claim.
 * Unconfirmed disposition/commit or lost authority is not retried.
 */
export async function prepareSkipperCampaignReply(claim: Claim, signal?: AbortSignal) {
  function current() {
    signal?.throwIfAborted();
    if (process.env.SKIPPER_CAMPAIGN_REPLY_DISPOSITION_ENABLED !== "true") reject();
  }
  current();
  const screened = await screenSkipperCampaignReplyClaim(claim,signal);
  current();
  verify(claim,screened);
  if (screened.status === "suppressed") return screened;
  if (screened.status !== "draft_pending") return reject();

  const review = async () => {
    current();
    const result = await markSkipperCampaignReplyForReview(claim,signal);
    current();
    verify(claim,result);
    if (result.status !== "review" && result.status !== "suppressed") return reject();
    return result;
  };

  // Only a draft operation lives inside this catch. Never catch and retry
  // uncertain DB completion, reservation, provider dispatch, or finalization.
  let drafted: Awaited<ReturnType<typeof draftSkipperCampaignReply>>;
  try {
    drafted = await draftSkipperCampaignReply(claim,signal);
  } catch {
    return review();
  }
  current();
  if (!Object.isFrozen(drafted) || drafted.claimId !== claim.claimId ||
      drafted.incomingId !== claim.incomingId || drafted.replyAuthorized !== false ||
      drafted.transmissionAuthorized !== false || drafted.notificationAuthorized !== false ||
      drafted.delegationAuthorized !== false || drafted.automaticRetryAllowed !== false) return review();

  // A newly detected opt-out must be re-read and finalized by the same
  // atomic disposition path; do not trust a caller-supplied status.
  if (drafted.status === "suppression_required") return review();
  if (drafted.status !== "drafted" || drafted.executionRunId !== claim.executionRunId ||
      drafted.memberId !== claim.memberId || drafted.persistedAuthorityRevalidated !== true) return review();
  return drafted;
}
