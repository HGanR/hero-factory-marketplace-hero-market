import "server-only";
import { autonomousRegistrationEnabled, listAutonomousRegistrationCandidates, claimAutonomousRegistration } from "./skipper-autonomous-registration-claim";
import { executeAutomaticSkipperRegistration } from "./executive-action-executors";
import { finalizeOwnedSkipperRegistrationClaim, reviewOwnedSkipperRegistrationClaim } from "./skipper-registration-outreach-ownership";

export async function deliverAutonomousSkipperRegistration(signal?: AbortSignal) {
  const summary = {discovered: 0, blocked: 0, sent: 0, review: 0};
  if (!autonomousRegistrationEnabled()) return summary;
  const candidates = await listAutonomousRegistrationCandidates(signal);
  summary.discovered = candidates.length;
  for (const candidate of candidates) {
    signal?.throwIfAborted();
    const claim = await claimAutonomousRegistration(candidate, signal);
    if (!claim) { summary.blocked++; continue; }
    try {
      const result = await executeAutomaticSkipperRegistration({
        adminUserId: claim.authorizedBy, approvalId: "standing-" + claim.claimId,
        registrationClaimId: claim.claimId, authorityMode: "autonomous", signal,
      }, candidate);
      const reservationId = result.data?.reservationId;
      if (result.ok && typeof reservationId === "string" &&
          await finalizeOwnedSkipperRegistrationClaim(candidate.memberId, claim.claimId, reservationId)) {
        summary.sent++;
        break;
      }
    } catch {
      // Never retry a claimed message whose provider outcome may be uncertain.
    }
    await reviewOwnedSkipperRegistrationClaim(candidate.memberId, claim.claimId);
    summary.review++;
    break;
  }
  return summary;
}
