import type { SkipperConversationCommand } from "./skipper-conversation-command";
import type { RegistrationAudienceCounts } from "./skipper-registration-audience-types";

import type { SkipperCampaignScope } from "./skipper-campaign-scope";

type Workflow = "registration_outreach" | "incoming_reply";
type Entry = {
  workflow: Workflow;
  status: string;
  executiveOwnershipConfirmed: boolean;
  authorization: { authorityGeneration: string; expiresAfter: number } | null;
};
export type ConversationSnapshot = {
  authorizations: readonly Entry[];
  executionFlags: { automaticCorrespondence: boolean; autonomousCorrespondence: boolean; emailVerification: boolean; scheduler: boolean; outreachSend: boolean };
};
export type CampaignCounts = RegistrationAudienceCounts;
export type ConversationDecision = {
  workflow: Workflow;
  action: "grant" | "suspend" | "revoke";
  expectedAuthorityGeneration: string | null;
  durationHours?: number;
  campaignScope?: SkipperCampaignScope;
};
export type ConversationReceipt = { requestId: string; auditId: string; expiresAfter: number };
export type ConversationOutcome = {
  status: "clarify" | "reported" | "preview" | "blocked" | "committed" | "unconfirmed";
  answer: string;
  receipts?: readonly ConversationReceipt[];
};

export type ConversationDependencies = {
  readStatus: () => Promise<ConversationSnapshot>;
  readCounts: () => Promise<CampaignCounts>;
  commit: (decision: ConversationDecision) => Promise<ConversationReceipt>;
  liveGovernance: boolean;
  campaignGovernanceConfigured?: boolean;
  specialistGovernanceConfigured?: boolean;
  registrationDeliveryConfigured: boolean;
};

function requestReference(error: unknown): string {
  const id = error && typeof error === "object" && "requestId" in error ? error.requestId : null;
  return typeof id === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)
    ? " Original request ID: " + id + "." : "";
}
function label(workflow: Workflow) {
  return workflow === "registration_outreach" ? "Registration outreach" : "Incoming replies";
}
function statusLine(snapshot: ConversationSnapshot): string {
  return snapshot.authorizations.map(row => {
    if (row.authorization && !row.executiveOwnershipConfirmed) return label(row.workflow) + ": not owned by this executive.";
    const expires = row.authorization && (row.status === "active" || row.status === "suspended")
      ? ", expires " + new Date(row.authorization.expiresAfter * 1000).toISOString().replace("T", " ").slice(0, 16) + " UTC" : "";
    return label(row.workflow) + ": " + row.status.replace(/_/g, " ") + expires + ".";
  }).join(" ");
}

async function describeCounts(read: ConversationDependencies["readCounts"]) {
  try {
    const c = await read();
    const display = (n: number | null) => n === null ? "unavailable" : String(n);
    return "Pending accounts: " + c.pending + " (same audience as Admin Pending Accounts). Total registered: " + c.total +
      ". New registrations today (UTC): " + c.today + ". Approved accounts: " + c.approved +
      ". Registration-consented pending accounts available for outreach preflight: " + display(c.consentEligible) +
      ". Eligible pending accounts already in the outreach queue: " + display(c.queuedEligible) +
      ". Pending accounts with a stored sent outreach record: " + display(c.contacted) +
      ". Matched incoming messages stored for pending accounts: " + display(c.matchedResponses) +
      ". These are stored records, not proof of a running campaign or successful delivery.";
  } catch {
    return "Current participant and response counts could not be verified.";
  }
}

/** Shared voice/text dispatcher. Never treats a model answer as authorization.
 * Campaign governance records reviewed scope only.
 * Operational execution remains independently gated.
 */
export async function dispatchSkipperConversationCommand(
  command: SkipperConversationCommand,
  deps: ConversationDependencies,
  dryRun: boolean
): Promise<ConversationOutcome> {
  if (command.kind === "clarify") return { status: "clarify", answer: command.answer + (command.audience === "pending_accounts" ? " " + await describeCounts(deps.readCounts) : "") };

  // Only the explicitly reviewed V3 permission may reach governance; no
  // full-scope request may silently degrade to an outreach-only grant.
  const consultationDescriptor = command.kind === "grant"
    ? Object.getOwnPropertyDescriptor(command, "specialistConsultation") : undefined;
  const requestsConsultation = command.kind === "grant" && "specialistConsultation" in command;
  const validConsultation = requestsConsultation &&
    consultationDescriptor?.enumerable === true &&
    consultationDescriptor.value === true &&
    command.kind === "grant" && command.audience === "pending_accounts";
  if (requestsConsultation &&
      (!validConsultation || dryRun || !deps.liveGovernance ||
       deps.specialistGovernanceConfigured !== true ||
       deps.campaignGovernanceConfigured !== true)) {
    return {
      status: dryRun || !deps.liveGovernance ? "preview" : "blocked",
      answer: "I understood the request for internal specialist consultation alongside outreach. " +
        "The consultation permission is not enabled for this campaign. " +
        "No partial authorization was recorded and no email was sent."
    };
  }

  // Pending-account preflight is read-only even in preview/dry-run.
  // No registration or execution is permitted in preview/dry-run.
  if (command.kind !== "status" && (dryRun || !deps.liveGovernance)) {
    if (command.kind === "grant") {
      const subject = command.audience === "pending_accounts" ? "existing pending accounts" : "newly enrolled registrations";
      return {
        status: "preview",
        answer: "Understood: " + command.durationHours + "-hour outreach authorization for " + subject +
          (command.replies ? ", including replies" : "") + (command.notify ? " and executive notifications" : "") +
          ". Preview only: no authorization has been granted and no email was sent." +
          (command.audience === "pending_accounts" ? " The current registration worker excludes prior enrollments; incoming reply and notification execution are not enabled for this cohort. " + await describeCounts(deps.readCounts) : "")
      };
    }
    return { status: "preview", answer: "Understood: " + command.action + " " + command.workflows.map(label).join(" and ") +
      ". Preview only: no authority has changed." };
  }

  let snapshot: ConversationSnapshot;
  try { snapshot = await deps.readStatus(); }
  catch { return { status: "blocked", answer: "I could not verify your executive standing authority. No authority has changed." }; }

  if (command.kind === "status") {
    return { status: "reported", answer: statusLine(snapshot) + " " + await describeCounts(deps.readCounts) +
      " Autonomous replies for the pending-account cohort and automatic executive notifications are not connected to standing authority." };
  }

  if (command.kind === "grant") {
    if (
      command.audience === "pending_accounts" &&
      deps.campaignGovernanceConfigured === true
    ) {
      const entry = snapshot.authorizations.find(
        a => a.workflow === "registration_outreach"
      );

      if (
        !entry ||
        (entry.authorization &&
          !entry.executiveOwnershipConfirmed) ||
        !["not_authorized", "expired", "revoked"]
          .includes(entry.status)
      ) {
        return {
          status: "blocked",
          answer: "A conflicting or unverified registration authorization exists. No new campaign grant was made. " +
            statusLine(snapshot)
        };
      }

      if (
        !Number.isSafeInteger(command.durationHours) ||
        command.durationHours < 1 ||
        command.durationHours > 720 ||
        typeof command.replies !== "boolean" ||
        typeof command.notify !== "boolean"
      ) {
        return {
          status: "blocked",
          answer: "The requested campaign scope is invalid. No authority has changed."
        };
      }

      const campaignScope: SkipperCampaignScope =
        Object.freeze({
          audience: "pending_accounts",
          durationHours: command.durationHours,
          replies: command.replies,
          notify: command.notify,
          ...(validConsultation ? { specialistConsultation: true as const } : {})
        });

      try {
        const receipt = await deps.commit({
          workflow: "registration_outreach",
          action: "grant",
          expectedAuthorityGeneration:
            entry.authorization?.authorityGeneration ?? null,
          durationHours: command.durationHours,
          campaignScope
        });

        return {
          status: "committed",
          receipts: [receipt],
          answer: "Your " + command.durationHours +
            "-hour campaign authorization for existing pending registered accounts is recorded. " +
            "Autonomous replies: " +
            (campaignScope.replies ? "authorized" : "not authorized") +
            ". Executive notifications: " +
            (campaignScope.notify ? "authorized" : "not authorized") +
            (validConsultation ? ". Specialist consultation: scoped authorization recorded" : "") +
            ". Journal receipt: " + receipt.auditId +
            ". Authorization is recorded; operational execution requires separate readiness checks. No email delivery, reply or notification is being claimed. " +
            await describeCounts(deps.readCounts)
        };
      } catch (error) {
        return {
          status: "unconfirmed",
          answer: "The campaign governance outcome could not be confirmed. Do not repeat the authorization; reconcile the original request in the governance journal." +
            requestReference(error)
        };
      }
    }

    if (command.audience === "pending_accounts" || command.replies || command.notify) {
      return { status: "blocked", answer: "I understood the " + command.durationHours +
        "-hour authorization, but the existing worker cannot safely execute the requested pending-account, reply or notification scope. No partial grant was made. " +
        await describeCounts(deps.readCounts) };
    }
    if (!deps.registrationDeliveryConfigured || !snapshot.executionFlags.automaticCorrespondence ||
        !snapshot.executionFlags.autonomousCorrespondence || !snapshot.executionFlags.emailVerification ||
        !snapshot.executionFlags.outreachSend) {
      return { status: "blocked", answer: "The registration delivery configuration is not verified as enabled. No authority has changed." };
    }
    const entry = snapshot.authorizations.find(a => a.workflow === "registration_outreach");
    if (!entry || (entry.authorization && !entry.executiveOwnershipConfirmed) || !["not_authorized", "expired", "revoked"].includes(entry.status)) {
      return { status: "blocked", answer: "A conflicting or unverified registration authorization exists. No new grant was made. " + statusLine(snapshot) };
    }
    try {
      const receipt = await deps.commit({ workflow: "registration_outreach", action: "grant",
        expectedAuthorityGeneration: entry.authorization?.authorityGeneration ?? null, durationHours: command.durationHours });
      return { status: "committed", receipts: [receipt], answer: "Your " + command.durationHours +
        "-hour standing registration authority is recorded. This is for newly enrolled registrations only; it does not authorize existing pending accounts, replies or notifications. " +
        "Journal receipt: " + receipt.auditId + ". Delivery is handled by the existing registration worker; no delivery is being claimed here." };
    } catch (error) {
      return { status: "unconfirmed", answer: "The governance outcome could not be confirmed. Do not repeat the authorization; reconcile the original request in the governance journal." + requestReference(error) };
    }
  }

  const receipts: ConversationReceipt[] = [];
  // All requested workflows are validated before any possible mutation.
  const targets = command.workflows.map(workflow => snapshot.authorizations.find(a => a.workflow === workflow));
  if (targets.some(a => !a || (a.authorization && !a.executiveOwnershipConfirmed))) {
    return { status: "blocked", answer: "I could not verify ownership of all requested standing-authority workflows. No authority has changed." };
  }
  for (const row of targets) {
    if (!row?.authorization || ["not_authorized", "revoked", "expired"].includes(row.status) ||
        (command.action === "suspend" && row.status === "suspended")) continue;
    try {
      const receipt = await deps.commit({ workflow: row.workflow, action: command.action, expectedAuthorityGeneration: row.authorization.authorityGeneration });
      receipts.push(receipt);
    } catch (error) {
      return { status: "unconfirmed", receipts, answer: "A standing-authority change could not be confirmed. " +
        receipts.length + " earlier change(s) have confirmed receipts. No further workflow was dispatched. Reconcile the original request; do not replay it." + requestReference(error) };
    }
  }
  return { status: receipts.length ? "committed" : "reported", receipts, answer: receipts.length
    ? "Confirmed " + command.action + " on " + receipts.length + " standing-authority workflow(s). This does not change separate pilot authorizations or recall messages already dispatched."
    : "The requested standing-authority workflows are already inactive or suspended. No new change was needed." };
}
