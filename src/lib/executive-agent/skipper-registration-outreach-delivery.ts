import "server-only";
import {
  acquireSkipperRegistrationClaim,
  finalizeOwnedSkipperRegistrationClaim,
  reviewOwnedSkipperRegistrationClaim,
} from "./skipper-registration-outreach-ownership";
import { executeAutomaticSkipperRegistration, type ExecutiveApprovalRow } from "./executive-action-executors";
import { listDueSkipperRegistrationOutreach } from "./skipper-registration-outreach-candidates";
import { getActiveSkipperPilotAuthorization } from "./skipper-automatic-correspondence-authorization";

/** Retired compatibility bridge.
 * Individually approved correspondence must use the persisted
 * single-use executive execution authority gateway.
 * This function intentionally performs no operational action.
 */
export async function deliverApprovedSkipperRegistrationOutreach(adminUserId: number, approval: ExecutiveApprovalRow) {
  void adminUserId;
  void approval;
  return { status: "blocked" as const };
}


/** Restricted standing-authorization registration worker.
 * Candidates originate exclusively from the persisted due queue.
 * No caller-supplied recipient, subject or message body.
 */
export async function deliverAutomaticSkipperRegistrationOutreach(
  parentSignal?: AbortSignal
) {
  parentSignal?.throwIfAborted();
  const summary = {
    discovered: 0,
    blocked: 0,
    sent: 0,
    review: 0,
  };

  if (
    process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED !== "true" ||
    process.env.SKIPPER_REGISTRATION_OUTREACH_QUEUE_ENABLED !== "true" ||
    process.env.SKIPPER_OUTREACH_SEND_ENABLED !== "true"
  ) return summary;

  const candidates = await listDueSkipperRegistrationOutreach(true);
  summary.discovered = candidates.length;

  for (const candidate of candidates) {
    parentSignal?.throwIfAborted();
    const grant = await getActiveSkipperPilotAuthorization(
      "registration_outreach",
      candidate.memberId,
      candidate.recipientEmail
    );

    if (!grant) {
      summary.blocked++;
      continue;
    }

    parentSignal?.throwIfAborted();

    const claimId = await acquireSkipperRegistrationClaim(
      candidate.memberId, parentSignal
    );

    if (!claimId) {
      summary.blocked++;
      continue;
    }

    try {
      parentSignal?.throwIfAborted();

      const result = await executeAutomaticSkipperRegistration(
        {
          adminUserId: grant.authorizedBy,
          approvalId: "standing-" + claimId,
          registrationClaimId: claimId,
          signal: parentSignal,
        },
        candidate
      );

      const reservationId = result.data?.reservationId;

      if (
        result.ok &&
        typeof reservationId === "string" &&
        await finalizeOwnedSkipperRegistrationClaim(
          candidate.memberId, claimId, reservationId
        )
      ) {
        summary.sent++;
        break;
      }
    } catch {
      // Never retry an uncertain transmission automatically.
    }

    await reviewOwnedSkipperRegistrationClaim(
      candidate.memberId, claimId
    );
    summary.review++;
    break;
  }

  return summary;
}
