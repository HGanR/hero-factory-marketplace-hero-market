import "server-only";

import {
  createSkipperRecoveryEvidenceDigest,
} from "./skipper-commercial-recovery-digest";


import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";

import { withSkipperCommercialDb } from "./skipper-commercial-db";

import {
  evaluateSkipperRecoveryEvidence,
  type SkipperRecoveryEvidence,
} from "./skipper-commercial-recovery-policy";

import {
  normalizeCorrespondenceAddress,
} from "./skipper-correspondence-identity";

import {
  getSkipperGoogleConfig,
} from "./skipper-google-config";

export type RecoveryTarget =
  | {
      workflow: "registration_outreach";
      memberId: number;
      claimId: string;
    }
  | {
      workflow: "incoming_reply";
      incomingId: string;
      claimId: string;
    };

type EvidenceRow = {
  queueStatus: unknown;
  claimId: unknown;
  claimedAt: unknown;
  memberId: unknown;
  currentMemberId: unknown;
  expectedRecipient: unknown;
  currentRecipient: unknown;
  queueReservationId: unknown;
  notificationId: unknown;
  notificationMemberId: unknown;
  notificationRecipient: unknown;
  notificationType: unknown;
  notificationStatus: unknown;
  notificationMetadata: unknown;
  sentAt: unknown;
  incomingId?: unknown;
  incomingMemberId?: unknown;
  incomingAgentId?: unknown;
  incomingMessageId?: unknown;
  incomingThreadId?: unknown;
  incomingClassification?: unknown;
  queueAgentId?: unknown;
  queueMessageId?: unknown;
  queueThreadId?: unknown;
};

function validClaim(value: unknown): boolean {
  return typeof value === "string" &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
      .test(value);
}

function validId(value: unknown): value is string {
  return typeof value === "string" &&
    /^[a-zA-Z0-9_-]{1,191}$/.test(value);
}

function positiveInteger(value: unknown): number | null {
  if (
    typeof value !== "number" &&
    !(typeof value === "string" && /^[0-9]+$/.test(value))
  ) return null;

  const number = Number(value);

  return Number.isSafeInteger(number) && number > 0
    ? number
    : null;
}

function timestamp(value: unknown): number | null {
  const time = value instanceof Date
    ? value.getTime()
    : typeof value === "string"
      ? Date.parse(value)
      : NaN;

  return Number.isFinite(time) && time > 0
    ? time
    : null;
}

function metadata(value: unknown): Record<string, unknown> {
  if (typeof value !== "string" || value.length > 65536) {
    return {};
  }

  try {
    const parsed = JSON.parse(value);

    return parsed &&
      typeof parsed === "object" &&
      !Array.isArray(parsed)
      ? parsed
      : {};
  } catch {
    return {};
  }
}

function reservationIdentity(
  target: RecoveryTarget
): string {
  const key = target.workflow === "registration_outreach"
    ? [target.memberId, "initial"]
    : ["incoming_reply", target.incomingId];

  return "skipper-" + createHash("sha256")
    .update(JSON.stringify(key))
    .digest("hex");
}

/**
 * Read-only classification of persisted recovery evidence.
 *
 * No caller-supplied verification assertions.
 * No provider calls, queue mutations, retries or lock release.
 *
 * Results are advisory and require transactional revalidation.
 */
type RecoveryDatabase = Parameters<
  Parameters<typeof withSkipperCommercialDb>[0]
>[0];

type RecoveryEvidenceReader = (
  operation: (
    db: Pick<RecoveryDatabase, "execute">
  ) => Promise<unknown>
) => Promise<unknown>;

async function inspectRecoveryEvidence(
  target: RecoveryTarget,
  read: RecoveryEvidenceReader,
  lockRows: boolean,
  signal?: AbortSignal
) {
  signal?.throwIfAborted();

  if (!target || !validClaim(target.claimId)) {
    throw new Error("Invalid recovery target.");
  }

  if (
    target.workflow !== "registration_outreach" &&
    target.workflow !== "incoming_reply"
  ) {
    throw new Error("Invalid recovery workflow.");
  }

  if (
    target.workflow === "registration_outreach" &&
    positiveInteger(target.memberId) !== target.memberId
  ) {
    throw new Error("Invalid recovery member.");
  }

  if (
    target.workflow === "incoming_reply" &&
    (
      typeof target.incomingId !== "string" ||
      !/^[a-f0-9]{64}$/.test(target.incomingId)
    )
  ) {
    throw new Error("Invalid incoming recovery identity.");
  }

  const expectedReservation = reservationIdentity(target);

  const agentId = target.workflow === "incoming_reply"
    ? getSkipperGoogleConfig().agentId
    : null;

  const rows = await read(async db => {
    const query = target.workflow === "registration_outreach"
      ? sql`
        SELECT
          q.status AS queueStatus,
          q.claimId,
          q.claimedAt,
          q.memberId,
          m.id AS currentMemberId,
          m.email AS expectedRecipient,
          m.email AS currentRecipient,
          q.reservationId AS queueReservationId,
          e.id AS notificationId,
          e.userId AS notificationMemberId,
          e.recipientEmail AS notificationRecipient,
          e.emailType AS notificationType,
          e.status AS notificationStatus,
          e.metadata AS notificationMetadata,
          e.sentAt
        FROM skipper_registration_outreach_queue q
        LEFT JOIN marketplace_users m
          ON m.id = q.memberId
        LEFT JOIN email_notifications e
          ON BINARY e.id = ${expectedReservation}
        WHERE q.memberId = ${target.memberId}
          AND BINARY q.claimId = ${target.claimId}
          AND q.campaignRequestId IS NULL
        LIMIT 2
      `
      : sql`
        SELECT
          q.status AS queueStatus,
          q.claimId,
          q.claimedAt,
          q.memberId,
          m.id AS currentMemberId,
          i.senderEmail AS expectedRecipient,
          m.email AS currentRecipient,
          q.reservationId AS queueReservationId,
          e.id AS notificationId,
          e.userId AS notificationMemberId,
          e.recipientEmail AS notificationRecipient,
          e.emailType AS notificationType,
          e.status AS notificationStatus,
          e.metadata AS notificationMetadata,
          e.sentAt,
          i.id AS incomingId,
          i.memberId AS incomingMemberId,
          i.agentId AS incomingAgentId,
          i.gmailMessageId AS incomingMessageId,
          i.gmailThreadId AS incomingThreadId,
          i.classification AS incomingClassification,
          q.agentId AS queueAgentId,
          q.gmailMessageId AS queueMessageId,
          q.gmailThreadId AS queueThreadId
        FROM skipper_incoming_reply_queue q
        LEFT JOIN skipper_incoming_correspondence i
          ON i.id = q.incomingId
        LEFT JOIN marketplace_users m
          ON m.id = q.memberId
        LEFT JOIN email_notifications e
          ON BINARY e.id = ${expectedReservation}
        WHERE BINARY q.incomingId = ${target.incomingId}
          AND BINARY q.claimId = ${target.claimId}
        LIMIT 2
      `;

    const [result] = await db.execute(
      lockRows ? sql`${query} FOR UPDATE` : query
    );

    return result;
  });

  signal?.throwIfAborted();

  if (!Array.isArray(rows) || rows.length !== 1) {
    throw new Error("Unique recovery evidence unavailable.");
  }

  const row = rows[0] as unknown as EvidenceRow;

  if (
    row.queueStatus !== "processing" &&
    row.queueStatus !== "review"
  ) {
    throw new Error("Invalid recovery queue state.");
  }

  const meta = metadata(row.notificationMetadata);

  const memberId = positiveInteger(row.memberId);

  const claimedAt = timestamp(row.claimedAt);
  const sentAt = timestamp(row.sentAt);

  const expectedRecipient =
    typeof row.expectedRecipient === "string"
      ? normalizeCorrespondenceAddress(row.expectedRecipient)
      : null;

  const currentRecipient =
    typeof row.currentRecipient === "string"
      ? normalizeCorrespondenceAddress(row.currentRecipient)
      : null;

  const registration =
    target.workflow === "registration_outreach";

  const reservationStatus:
    SkipperRecoveryEvidence["reservationStatus"] =
      row.notificationId == null
        ? "missing"
        : row.notificationStatus === "PENDING"
          ? "PENDING"
          : row.notificationStatus === "SENT"
            ? "SENT"
            : "other";

  const evidence: SkipperRecoveryEvidence = {
    queueStatus: row.queueStatus,
    reservationStatus,

    claimIdentityMatches:
      validClaim(row.claimId) &&
      row.claimId === target.claimId &&
      claimedAt !== null,

    reservationIdentityMatches:
      row.queueReservationId === expectedReservation &&
      row.notificationId === expectedReservation &&
      row.notificationType === "SKIPPER_OUTREACH",

    memberIdentityMatches:
      memberId !== null &&
      positiveInteger(row.currentMemberId) === memberId &&
      positiveInteger(row.notificationMemberId) === memberId &&
      (registration
        ? memberId === target.memberId
        : positiveInteger(row.incomingMemberId) === memberId),

    recipientIdentityMatches:
      expectedRecipient !== null &&
      expectedRecipient === currentRecipient &&
      (registration
        ? row.expectedRecipient === row.currentRecipient &&
          row.notificationRecipient === row.currentRecipient
        : row.notificationRecipient === expectedRecipient),

    authorizationMetadataMatches:
      meta.approvalId === "standing-" + target.claimId &&
      typeof meta.authorizedBy === "number" &&
      Number.isSafeInteger(meta.authorizedBy) &&
      meta.authorizedBy > 0 &&
      (registration
        ? meta.authorizationMode === "standing_registration" &&
          meta.purpose === "initial_outreach" &&
          meta.registrationClaimId === target.claimId
        : meta.authorizationMode === "standing_incoming_reply" &&
          meta.purpose === "follow_up" &&
          meta.incomingId === target.incomingId),

    threadIdentityMatches:
      (registration ||
        (
          validId(meta.gmailThreadId) &&
          typeof agentId === "string" &&
          agentId.length > 0 &&
          row.incomingId === target.incomingId &&
          row.queueAgentId === agentId &&
          row.incomingAgentId === agentId &&
          row.incomingClassification === "THREAD_ADDRESS_MATCH" &&
          validId(row.queueMessageId) &&
          row.queueMessageId === row.incomingMessageId &&
          row.queueThreadId === row.incomingThreadId &&
          meta.gmailThreadId === row.incomingThreadId &&
          meta.gmailMessageId !== row.incomingMessageId
        )),

    gmailMessageId: validId(meta.gmailMessageId)
      ? meta.gmailMessageId
      : null,

    gmailThreadId: validId(meta.gmailThreadId)
      ? meta.gmailThreadId
      : null,

    sentAtVerified:
      claimedAt !== null &&
      sentAt !== null &&
      sentAt >= claimedAt,

    reconciliationCleared:
      meta.reconciliationRequired === false,
  };

  // Project only explicitly selected persisted evidence.
  // Do not include correspondence bodies or arbitrary metadata.
  const boundedString = (value: unknown): string | null =>
    typeof value === "string" && value.length <= 1024
      ? value
      : null;

  const evidenceDigest = createSkipperRecoveryEvidenceDigest(
    registration
      ? {
          operation: "registration_reconciliation",
          targetId: String(target.memberId),
          claimId: target.claimId,
        }
      : {
          operation: "incoming_reply_review",
          targetId: target.incomingId,
          claimId: target.claimId,
        },
    {
      projectionVersion: 1,
      policyEvidence: evidence,
      persisted: {
        claimId: boundedString(row.claimId),
        claimedAt,
        sentAt,
        memberId,
        currentMemberId: positiveInteger(row.currentMemberId),
        notificationMemberId: positiveInteger(row.notificationMemberId),
        expectedRecipient: boundedString(row.expectedRecipient),
        currentRecipient: boundedString(row.currentRecipient),
        notificationRecipient: boundedString(row.notificationRecipient),
        queueReservationId: boundedString(row.queueReservationId),
        notificationId: boundedString(row.notificationId),
        notificationType: boundedString(row.notificationType),
        notificationStatus: boundedString(row.notificationStatus),
        approvalId: boundedString(meta.approvalId),
        authorizedBy:
          typeof meta.authorizedBy === "number"
          && Number.isSafeInteger(meta.authorizedBy)
          && meta.authorizedBy > 0
            ? meta.authorizedBy
            : null,
        authorizationMode: boundedString(meta.authorizationMode),
        purpose: boundedString(meta.purpose),
        registrationClaimId: boundedString(meta.registrationClaimId),
        metadataIncomingId: boundedString(meta.incomingId),
        reconciliationRequired:
          typeof meta.reconciliationRequired === "boolean"
            ? meta.reconciliationRequired
            : null,
        incoming: registration ? null : {
          incomingId: boundedString(row.incomingId),
          memberId: positiveInteger(row.incomingMemberId),
          agentId: boundedString(row.incomingAgentId),
          messageId: boundedString(row.incomingMessageId),
          threadId: boundedString(row.incomingThreadId),
          classification: boundedString(row.incomingClassification),
          queueAgentId: boundedString(row.queueAgentId),
          queueMessageId: boundedString(row.queueMessageId),
          queueThreadId: boundedString(row.queueThreadId),
          configuredAgentId: boundedString(agentId),
        },
      },
    }
  );

  signal?.throwIfAborted();

  let decision = evaluateSkipperRecoveryEvidence(evidence);

  // A SENT reply notification and an unresolved reply queue
  // contradict the normal atomic finalization contract.
  // Do not automatically correct this abnormal state.
  if (
    !registration &&
    decision.action === "finalize_confirmed_delivery"
  ) {
    decision = {
      ...decision,
      action: "hold_for_reconciliation",
      reason: "ATOMIC_REPLY_STATE_INCONSISTENT",
    };
  }

  return {
    workflow: target.workflow,
    mode: "read_only" as const,
    evidenceDigest,
    evidenceProjectionVersion: 1 as const,
    decision,
    historicalAuthorizationIndependentlyVerified: false as const,
    transactionalRevalidationRequired: true as const,
    mutationAuthorized: false as const,
    ownershipReleased: false as const,
    messagesSent: 0 as const,
  };
}


/**
 * Public read-only recovery inspection.
 * Never locks or modifies persistent records.
 */
export async function loadSkipperCommercialRecoveryEvidence(
  target: RecoveryTarget,
  signal?: AbortSignal
) {
  return inspectRecoveryEvidence(
    target,
    operation => withSkipperCommercialDb(operation, signal),
    false,
    signal
  );
}

/**
 * Internal transaction-bound inspection.
 *
 * Caller must supply an active database transaction.
 * The caller must retain that transaction through any
 * subsequent conditional queue finalization.
 *
 * This function does not authorize or perform mutations.
 */
export async function inspectLockedSkipperRecoveryEvidence(
  transaction: Parameters<
    Parameters<RecoveryDatabase["transaction"]>[0]
  >[0],
  target: RecoveryTarget,
  signal?: AbortSignal
) {
  return inspectRecoveryEvidence(
    target,
    operation => operation(transaction),
    true,
    signal
  );
}
