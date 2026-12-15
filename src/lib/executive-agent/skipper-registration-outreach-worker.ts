import "server-only";
import { listDueSkipperRegistrationOutreach } from "./skipper-registration-outreach-candidates";
import { hasActiveSkipperPilotAuthorization } from "./skipper-automatic-correspondence-authorization";

/** Dry-run worker only. No approvals, queue mutations or provider calls.
 * Counts are safe for operational diagnostics; recipient data is not returned.
 */
export async function inspectSkipperRegistrationOutreachBatch() {
  const candidates = await listDueSkipperRegistrationOutreach();
  let authorized = 0;
  for (const candidate of candidates) {
    if (await hasActiveSkipperPilotAuthorization("registration_outreach", candidate.memberId, candidate.recipientEmail)) {
      authorized++;
    }
  }
  return {
    mode: "dry_run_only" as const,
    discovered: candidates.length,
    authorized,
    blocked: candidates.length - authorized,
    sent: 0,
  };
}
