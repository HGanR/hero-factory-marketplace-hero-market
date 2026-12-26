import "server-only";

import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { parseSkipperConversationCommand } from "./skipper-conversation-command";
import { dispatchSkipperConversationCommand, type CampaignCounts, type ConversationDecision } from "./skipper-conversation-dispatch";
import { getSkipperStandingAuthorityStatus, executeRegisteredGovernanceRequest } from "./skipper-autonomous-governance";
import { registerGovernanceRequest } from "./skipper-governance-registration-owner";
import { createGovernanceFingerprint, type GovernanceFingerprintInput } from "./skipper-governance-fingerprint";
import { withSkipperCommercialDb } from "./skipper-commercial-db";
import { parseSkipperDatabaseInteger } from "./skipper-database-integer";
import { autonomousRegistrationEnabled } from "./skipper-autonomous-registration-claim";
import { SKIPPER_EMAIL_CONSENT_VERSION } from "@/lib/marketplace/skipper-email-verification-store";
import type { ExecutiveOrchestratorResult } from "./executive-agent-orchestrator";

/** Aggregates only. Never returns addresses, names, or message content to voice/TTS.
 * This preflight does not enroll, enqueue, approve, claim, draft or send.
 * The existing verified executive owner check must run before this query.
 */
async function readPendingCampaignCounts(signal?: AbortSignal): Promise<CampaignCounts> {
  return withSkipperCommercialDb(async db => {
    const [rows] = await db.execute(sql`
      SELECT COUNT(DISTINCT m.id) AS pending,
        COUNT(DISTINCT CASE WHEN
          e.memberId IS NOT NULL AND p.memberId IS NOT NULL AND v.memberId IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM email_notifications n
            WHERE (n.userId = m.id OR BINARY LOWER(TRIM(n.recipientEmail)) = BINARY LOWER(TRIM(m.email)))
              AND (n.status = 'BOUNCED' OR (n.emailType = 'SKIPPER_OUTREACH' AND n.status IN ('PENDING','SENT')))
          )
          THEN m.id END) AS verifiedEligible,
        COUNT(DISTINCT CASE WHEN
          e.memberId IS NOT NULL AND p.memberId IS NOT NULL AND v.memberId IS NOT NULL
          AND q.status = 'queued' AND q.claimId IS NULL AND q.reservationId IS NULL
          AND q.authorityGeneration IS NULL AND q.createdAt >= e.enrolledAt AND q.dueAt <= UTC_TIMESTAMP()
          AND NOT EXISTS (
            SELECT 1 FROM email_notifications n
            WHERE (n.userId = m.id OR BINARY LOWER(TRIM(n.recipientEmail)) = BINARY LOWER(TRIM(m.email)))
              AND (n.status = 'BOUNCED' OR (n.emailType = 'SKIPPER_OUTREACH' AND n.status IN ('PENDING','SENT')))
          )
          THEN m.id END) AS queuedEligible
      FROM marketplace_users m
      LEFT JOIN skipper_autonomous_correspondence_enrollments e ON e.memberId = m.id
        AND e.revokedAt IS NULL AND e.enrolledAt <= UTC_TIMESTAMP()
        AND e.consentVersion = ${SKIPPER_EMAIL_CONSENT_VERSION}
        AND BINARY e.recipientEmail = BINARY LOWER(TRIM(m.email))
      LEFT JOIN skipper_correspondence_preferences p ON p.memberId = m.id
        AND p.suppressedAt IS NULL AND p.consentRecordedAt IS NOT NULL
        AND p.consentRecordedAt <= UTC_TIMESTAMP() AND p.consentRecordedAt = e.consentRecordedAt
        AND BINARY p.recipientEmail = BINARY e.recipientEmail
      LEFT JOIN skipper_email_verifications v ON v.memberId = m.id
        AND v.revokedAt IS NULL AND v.consumedAt IS NOT NULL
        AND v.createdAt <= v.consumedAt AND v.consumedAt < v.expiresAt
        AND v.consumedAt <= e.enrolledAt AND v.consentVersion = e.consentVersion
        AND e.consentRecordedAt <= v.createdAt
        AND BINARY v.recipientEmail = BINARY e.recipientEmail
      LEFT JOIN skipper_registration_outreach_queue q ON q.memberId = m.id
      WHERE m.isApproved = 0
    `);
    signal?.throwIfAborted();
    const [incoming] = await db.execute(sql`
      SELECT COUNT(DISTINCT i.id) AS matchedResponses
      FROM skipper_incoming_correspondence i
      JOIN marketplace_users m ON m.id = i.memberId
      JOIN email_notifications n ON n.id = i.outboundNotificationId AND n.userId = i.memberId
        AND BINARY LOWER(TRIM(n.recipientEmail)) = BINARY i.senderEmail
        AND n.emailType = 'SKIPPER_OUTREACH' AND n.status = 'SENT'
      WHERE m.isApproved = 0 AND i.classification = 'THREAD_ADDRESS_MATCH'
        AND BINARY LOWER(TRIM(m.email)) = BINARY i.senderEmail
        AND CASE WHEN JSON_VALID(n.metadata) THEN JSON_UNQUOTE(JSON_EXTRACT(n.metadata, '$.gmailThreadId')) ELSE NULL END = i.gmailThreadId
    `);
    if (!Array.isArray(rows) || rows.length !== 1 || !Array.isArray(incoming) || incoming.length !== 1) {
      throw new Error("Campaign preflight unavailable");
    }
    const values = [rows[0]?.pending, rows[0]?.verifiedEligible, rows[0]?.queuedEligible, incoming[0]?.matchedResponses].map(parseSkipperDatabaseInteger);
    if (values.some(v => !Number.isSafeInteger(v) || v < 0) || values[2] > values[1] || values[1] > values[0]) throw new Error("Invalid aggregate evidence");
    return { pending: values[0], verifiedEligible: values[1], queuedEligible: values[2], matchedResponses: values[3] };
  }, signal);
}

export async function handleSkipperConversationTurn(input: {
  prompt: string; adminUserId: number; dryRun: boolean; sameOrigin: boolean; signal?: AbortSignal;
}): Promise<ExecutiveOrchestratorResult | null> {
  const command = parseSkipperConversationCommand(input.prompt);
  if (!command) return null;

  const liveGovernance = input.sameOrigin && process.env.VERCEL_ENV === "production" &&
    process.env.SKIPPER_CONVERSATIONAL_GOVERNANCE_ENABLED === "true";
  const outcome = await dispatchSkipperConversationCommand(command, {
    liveGovernance,
    registrationDeliveryConfigured: autonomousRegistrationEnabled() &&
      process.env.SKIPPER_VERIFICATION_DELIVERY_ENABLED === "true",
    readStatus: () => getSkipperStandingAuthorityStatus(input.adminUserId, input.signal),
    readCounts: () => readPendingCampaignCounts(input.signal),
    commit: async (decision: ConversationDecision) => {
      // A user-authenticated, explicit command is the reviewed decision.
      // No model output or client-supplied executive ID/generation is accepted.
      if (!liveGovernance || input.dryRun || !input.sameOrigin) throw new Error("Live conversational governance disabled");
      input.signal?.throwIfAborted();
      const requestId = randomUUID();
      const reviewed: GovernanceFingerprintInput = Object.freeze({
        ...decision, requestId, adminUserId: input.adminUserId,
        humanConfirmed: true,
        rationale: ("Authenticated conversational instruction: " + input.prompt.trim().replace(/[\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ")).slice(0, 1000)
      });
      try {
        const fingerprint = createGovernanceFingerprint(reviewed);
        const registered = await registerGovernanceRequest(reviewed, input.signal);
        if (!registered.registrationCommitted || registered.requestId !== requestId ||
            registered.requestFingerprint !== fingerprint || registered.adminUserId !== input.adminUserId ||
            registered.status !== "pending") throw new Error("Governance registration unconfirmed");
        input.signal?.throwIfAborted();
        const committed = await executeRegisteredGovernanceRequest(reviewed, input.signal);
        if (!committed.governanceCommitted || committed.journal.requestId !== requestId ||
            committed.journal.requestFingerprint !== fingerprint) throw new Error("Governance execution unconfirmed");
        return { requestId, auditId: committed.auditId, expiresAfter: committed.authorization.expiresAfter };
      } catch {
        // Never retry an interrupted registration or execution. Preserve request
        // identity for the operator's existing reconciliation workflow.
        throw Object.assign(new Error("GOVERNANCE_OUTCOME_UNCONFIRMED"), { requestId });
      }
    }
  }, input.dryRun);

  return {
    answer: outcome.answer, insights: [], recommendedActions: [], todos: [], charts: [],
    referencedClients: [], referencedAgents: [], requiresApproval: [], suggestedMemoryItems: [],
    plannerMeta: {
      reasoningMode: "deterministic", confidence: 1, proposedApprovalsCount: 0,
      voiceShortCircuit: "operational_query",
      voiceOperationalData: {
        correspondenceCommand: true, correspondenceStatus: outcome.status,
        ...(outcome.receipts ? { governanceReceipts: outcome.receipts } : {})
      }
    }
  };
}
