import "server-only";

import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";

import {
  inspectLockedSkipperRecoveryEvidence,
} from "./skipper-commercial-recovery-evidence";

type RecoveryTransaction = Parameters<
  typeof inspectLockedSkipperRecoveryEvidence
>[0];

export type RegistrationRecoveryTarget = {
  memberId: number;
  claimId: string;
};

function validTarget(
  target: RegistrationRecoveryTarget
): boolean {
  return Boolean(
    target &&
    typeof target.memberId === "number" &&
    Number.isSafeInteger(target.memberId) &&
    target.memberId > 0 &&
    typeof target.claimId === "string" &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
      .test(target.claimId)
  );
}

function reservationIdForMember(
  memberId: number
): string {
  return "skipper-" + createHash("sha256")
    .update(JSON.stringify([memberId, "initial"]))
    .digest("hex");
}

/**
 * Internal registration recovery transaction primitive.
 *
 * This module is intentionally not connected to an API,
 * scheduler, administrator action or production workflow.
 *
 * The caller must establish administrative authorization,
 * execution quiescence and an active database transaction.
 *
 * The caller must also persist a recovery audit record
 * within the same transaction before committing.
 *
 * This primitive never sends correspondence, retries a
 * transmission, changes notification evidence or releases
 * scheduler ownership.
 */
export async function reconcileConfirmedRegistrationInTransaction(
  transaction: RecoveryTransaction,
  target: RegistrationRecoveryTarget,
  signal?: AbortSignal
) {
  signal?.throwIfAborted();

  if (!validTarget(target)) {
    throw new Error("Invalid registration recovery target.");
  }

  const memberId = target.memberId;
  const claimId = target.claimId;
  const reservationId = reservationIdForMember(memberId);

  const inspection =
    await inspectLockedSkipperRecoveryEvidence(
      transaction,
      {
        workflow: "registration_outreach",
        memberId,
        claimId,
      },
      signal
    );

  signal?.throwIfAborted();

  if (
    inspection.workflow !== "registration_outreach" ||
    inspection.decision.action !==
      "finalize_confirmed_delivery"
  ) {
    return {
      status: "held" as const,
      reason: inspection.decision.reason,
      affectedRows: 0,
      messagesSent: 0,
      automaticRetryAllowed: false as const,
      ownershipReleased: false as const,
    };
  }

  // Only reviewed records are eligible.
  // A processing record may still belong to an active worker.
  //
  // Reassert the canonical persisted evidence in the
  // conditional write, even after locked inspection.

  const [result] = await transaction.execute(sql`
    UPDATE skipper_registration_outreach_queue q
    INNER JOIN marketplace_users m
      ON m.id = q.memberId
    INNER JOIN email_notifications e
      ON e.id = q.reservationId
    SET
      q.status = 'sent',
      q.completedAt = UTC_TIMESTAMP()
    WHERE q.memberId = ${memberId}
      AND BINARY q.claimId = ${claimId}
      AND q.status = 'review'
      AND q.campaignRequestId IS NULL
      AND q.claimedAt IS NOT NULL
      AND BINARY q.reservationId = ${reservationId}
      AND BINARY e.id = ${reservationId}
      AND e.userId = q.memberId
      AND BINARY e.recipientEmail = BINARY m.email
      AND e.emailType = 'SKIPPER_OUTREACH'
      AND e.status = 'SENT'
      AND e.sentAt IS NOT NULL
      AND e.sentAt >= q.claimedAt
      AND CASE
        WHEN JSON_VALID(e.metadata) = 1 THEN
          JSON_UNQUOTE(
            JSON_EXTRACT(e.metadata, '$.approvalId')
          ) = ${"standing-" + claimId}
          AND JSON_UNQUOTE(
            JSON_EXTRACT(e.metadata, '$.authorizationMode')
          ) = 'standing_registration'
          AND JSON_UNQUOTE(
            JSON_EXTRACT(e.metadata, '$.registrationClaimId')
          ) = ${claimId}
          AND JSON_UNQUOTE(
            JSON_EXTRACT(e.metadata, '$.purpose')
          ) = 'initial_outreach'
          AND JSON_TYPE(
            JSON_EXTRACT(e.metadata, '$.authorizedBy')
          ) = 'INTEGER'
          AND CAST(
            JSON_UNQUOTE(
              JSON_EXTRACT(e.metadata, '$.authorizedBy')
            ) AS SIGNED
          ) > 0
          AND JSON_TYPE(
            JSON_EXTRACT(e.metadata, '$.gmailMessageId')
          ) = 'STRING'
          AND JSON_UNQUOTE(
            JSON_EXTRACT(e.metadata, '$.gmailMessageId')
          ) REGEXP '^[a-zA-Z0-9_-]{1,191}$'
          AND JSON_TYPE(
            JSON_EXTRACT(e.metadata, '$.gmailThreadId')
          ) = 'STRING'
          AND JSON_UNQUOTE(
            JSON_EXTRACT(e.metadata, '$.gmailThreadId')
          ) REGEXP '^[a-zA-Z0-9_-]{1,191}$'
          AND JSON_TYPE(
            JSON_EXTRACT(e.metadata, '$.reconciliationRequired')
          ) = 'BOOLEAN'
          AND JSON_UNQUOTE(
            JSON_EXTRACT(e.metadata, '$.reconciliationRequired')
          ) = 'false'
        ELSE FALSE
      END
  `);

  signal?.throwIfAborted();

  const affectedRows = (
    result as unknown as {
      affectedRows?: unknown;
    }
  )?.affectedRows;

  if (affectedRows !== 1) {
    // The transaction owner must roll back on this error.
    throw new Error(
      "Registration recovery conditional update failed."
    );
  }

  // This describes an uncommitted transaction result.
  // The transaction owner must not report successful
  // recovery until the audit record and commit succeed.

  return {
    status: "updated_in_transaction" as const,
    reason: "CONFIRMED_REGISTRATION_QUEUE_CORRECTED",
    affectedRows: 1,
    commitConfirmed: false as const,
    auditRequired: true as const,
    messagesSent: 0,
    automaticRetryAllowed: false as const,
    ownershipReleased: false as const,
  };
}
