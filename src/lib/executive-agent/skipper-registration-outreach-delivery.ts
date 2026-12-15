import "server-only";
import { getDb } from "@/lib/db";
import { executeExecutiveApprovedAction, type ExecutiveApprovalRow } from "./executive-action-executors";
import { listDueSkipperRegistrationOutreach } from "./skipper-registration-outreach-candidates";
import { hasActiveSkipperPilotAuthorization } from "./skipper-automatic-correspondence-authorization";
import { claimSkipperRegistrationOutreach, finalizeSkipperRegistrationOutreach, markSkipperRegistrationOutreachForReview } from "./skipper-registration-outreach-claim";

/** Bridge for a real, individually approved introductory message.
 * No approval creation or standing-grant substitution occurs here.
 * Not exposed as an HTTP endpoint or scheduled job.
 */
export async function deliverApprovedSkipperRegistrationOutreach(adminUserId: number, approval: ExecutiveApprovalRow) {
  if (approval.adminUserId !== adminUserId || approval.proposedAction !== "sendMemberOutreachEmail" || approval.status !== "approved" || approval.executedAt) return { status: "blocked" as const };
  const payload = JSON.parse(approval.payloadJson);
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
