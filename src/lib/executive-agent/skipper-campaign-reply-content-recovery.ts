import "server-only";
import { withLockedSkipperCampaignReplyContent, type CampaignReplyCommittedClaim } from "./skipper-campaign-reply-locked-content";

/** Read-only recovery. No mutation, AI, provider or delivery capability.
 * The shared locked reader independently verifies all persisted evidence.
 * Returned plaintext is untrusted and remains within the correspondence boundary.
 */
export async function recoverSkipperCampaignReplyContent(
  claim: CampaignReplyCommittedClaim, parentSignal?: AbortSignal
) {
  const result = await withLockedSkipperCampaignReplyContent(claim, async (_tx,verified)=>verified, parentSignal);
  return Object.freeze({claimId:claim.claimId,executionRunId:claim.executionRunId,
    content:result.content,authorityFingerprint:result.grant.requestFingerprint,
    specialistConsultationRequired:result.grant.specialistConsultationRequired,commitConfirmed:true as const,draftAuthorized:false as const,
    replyAuthorized:false as const,transmissionAuthorized:false as const,
    notificationAuthorized:false as const,automaticRetryAllowed:false as const});
}
