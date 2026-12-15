import "server-only";
import {
  acquireSkipperRegistrationClaim,
  finalizeOwnedSkipperRegistrationClaim,
  reviewOwnedSkipperRegistrationClaim,
} from "./skipper-registration-outreach-ownership";
import { getSchemaDb as getDb } from "@/lib/db";
import { executeAutomaticSkipperRegistration, executeExecutiveApprovedAction, type ExecutiveApprovalRow } from "./executive-action-executors";
import { listDueSkipperRegistrationOutreach } from "./skipper-registration-outreach-candidates";
import { getActiveSkipperPilotAuthorization, hasActiveSkipperPilotAuthorization } from "./skipper-automatic-correspondence-authorization";
import { claimSkipperRegistrationOutreach, finalizeSkipperRegistrationOutreach, markSkipperRegistrationOutreachForReview } from "./skipper-registration-outreach-claim";

/** Bridge for a real, individually approved introductory message.
 * No approval creation or standing-grant substitution occurs here.
 * Not exposed as an HTTP endpoint or scheduled job.
 */
export async function deliverApprovedSkipperRegistrationOutreach(adminUserId: number, approval: ExecutiveApprovalRow) {
  if (approval.adminUserId !== adminUserId || approval.proposedAction !== "sendMemberOutreachEmail" || approval.status !== "approved" || approval.executedAt) return { status: "blocked" as const };
  let payload;
  try {
    payload = JSON.parse(approval.payloadJson);
  } catch {
    return { status: "blocked" as const };
  }
  const candidate = (await listDueSkipperRegistrationOutreach()).find(c =>
    c.memberId === payload?.memberId && c.recipientEmail === payload?.recipientEmail &&
    c.subject === payload?.subject && c.bodyText === payload?.bodyText && c.purpose === payload?.purpose);
  if (!candidate || !(await hasActiveSkipperPilotAuthorization("registration_outreach", candidate.memberId, candidate.recipientEmail))) return { status: "blocked" as const };
  const db = await getDb();
  if (!(await claimSkipperRegistrationOutreach(candidate.memberId))) return { status: "blocked" as const };
  try {
    if (await hasActiveSkipperPilotAuthorization("registration_outreach", candidate.memberId, candidate.recipientEmail)) {
      const result = await executeExecutiveApprovedAction(db, { adminUserId, approval });
      const reservationId = result.data?.reservationId;
      if (result.ok && typeof reservationId === "string" && await finalizeSkipperRegistrationOutreach(candidate.memberId, reservationId)) return { status: "sent" as const };
    }
  } catch {
    // An interrupted provider call must never trigger an automatic retry.
  }
  await markSkipperRegistrationOutreachForReview(candidate.memberId);
  return { status: "review" as const };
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
