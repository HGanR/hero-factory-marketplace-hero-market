import "server-only";

import { readSkipperCommercialExecutionMode } from "./skipper-campaign-registration-stage";
import { runSkipperCommercialExecution } from "./skipper-commercial-execution";

/** Called only after the existing CRON_SECRET authorization succeeds.
 * A registration consent switch does not by itself authorize transmission.
 * Never run the legacy pilot or individual registration worker in this mode.
 */
export async function runSkipperConsentCampaignCron(signal: AbortSignal) {
  if (
    process.env.VERCEL_ENV !== "production" ||
    process.env.SKIPPER_REGISTRATION_CONSENT_ONLY_ENABLED !== "true" ||
    process.env.SKIPPER_COMMERCIAL_SCHEDULER_ENABLED !== "true" ||
    process.env.SKIPPER_COMMERCIAL_HTTP_EXECUTION_ENABLED !== "true" ||
    process.env.SKIPPER_CAMPAIGN_REPLY_STAGE_ENABLED !== "true" ||
    readSkipperCommercialExecutionMode() !== "campaign"
  ) return { status: "one_contact_campaign_only" as const };

  signal.throwIfAborted();
  return runSkipperCommercialExecution(signal);
}
