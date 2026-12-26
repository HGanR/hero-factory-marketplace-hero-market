import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";

import {
  withSkipperCommercialDb,
} from "./skipper-commercial-db";

import {
  campaignRegistrationEnabled,
} from "./skipper-campaign-registration-claim";

import {
  isSkipperAuthorityGeneration,
} from "./skipper-authority-generation";

import {
  normalizeSkipperCampaignActiveTransmissionAuthority,
} from "./skipper-campaign-active-transmission-authority";

import {
  inspectLockedSkipperCampaignPendingReservation,
} from "./skipper-campaign-pending-reservation";

import {
  inspectLockedSkipperCampaignAttemptReconciliation,
} from "./skipper-campaign-attempt-reconciliation";

export type CampaignTransmissionAttemptReceipt =
  Readonly<{
    reservationId: string;
    attemptId: string;
    campaignRunId: string;
    campaignRequestId: string;
    authorityGeneration: string;
    registrationClaimId: string;
    memberId: number;
    messageDigest: string;
    journalVersion: 1;
    campaignMetadataVersion: 2;
    status: "intent_recorded";
    commitConfirmed: true;
    transmissionAuthorized: false;
    automaticRetryAllowed: false;
  }>;

/**
 * Record a unique campaign transmission intent.
 *
 * The scheduler fence, pending reservation verification
 * and insert-only attempt recording use one transaction.
 *
 * Existing attempts cannot be resumed or reused.
 *
 * A successful receipt confirms journal insertion,
 * not provider transmission authority.
 *
 * No Gmail calls, automatic retries, ownership release
 * or historical recovery occur in this module.
 */
export async function recordSkipperCampaignTransmissionAttempt(
  input: unknown,
  reservationId: unknown,
  signal?: AbortSignal
): Promise<CampaignTransmissionAttemptReceipt | null> {
  signal?.throwIfAborted();

  if (!campaignRegistrationEnabled()) {
    return null;
  }

  const reviewed =
    normalizeSkipperCampaignActiveTransmissionAuthority(
      input
    );

  if (!reviewed) return null;

  const {
    campaignRunId,
    campaignRequestId,
    authorityGeneration,
    registrationClaimId,
    adminUserId,
    approvalId,
    memberId,
    recipientEmail,
  } = reviewed;

  const expectedReservationId =
    "skipper-" + createHash("sha256")
      .update(JSON.stringify([
        memberId,
        "initial"
      ]))
      .digest("hex");

  if (
    typeof reservationId !== "string" ||
    reservationId !== expectedReservationId
  ) return null;

  const assertExecution = () => {
    signal?.throwIfAborted();

    if (!campaignRegistrationEnabled()) {
      throw new Error("CAMPAIGN_EXECUTION_DISABLED");
    }
  };

  const recorded = await withSkipperCommercialDb(
    db => db.transaction(async transaction => {

      assertExecution();

      const pending =
        await inspectLockedSkipperCampaignPendingReservation(
          transaction,
          reviewed,
          reservationId,
          signal
        );

      signal?.throwIfAborted();

      if (!pending) return null;

      if (
        pending.reservationId !== reservationId ||
        pending.campaignRunId !== campaignRunId ||
        pending.campaignRequestId !== campaignRequestId ||
        pending.authorityGeneration !== authorityGeneration ||
        pending.registrationClaimId !== registrationClaimId ||
        pending.adminUserId !== adminUserId ||
        pending.approvalId !== approvalId ||
        pending.memberId !== memberId ||
        pending.recipientEmail !== recipientEmail ||
        pending.reservationStatus !== "PENDING" ||
        pending.campaignMetadataVersion !== 2 ||
        pending.schedulerLockedInTransaction !== true ||
        pending.transmissionAuthorized !== false ||
        pending.commitConfirmed !== false ||
        typeof pending.messageDigest !== "string" ||
        !/^[a-f0-9]{64}$/.test(pending.messageDigest)
      ) {
        throw new Error(
          "CAMPAIGN_ATTEMPT_EVIDENCE_MISMATCH"
        );
      }

      // Pending reservation verification has already
      // acquired the scheduler fence in this transaction.
      //
      // Do not record another transmission intent while
      // an earlier attempt has unresolved delivery evidence,
      // including attempts from another execution.

      assertExecution();

      const reconciliation =
        await inspectLockedSkipperCampaignAttemptReconciliation(
          transaction,
          campaignRunId,
          signal
        );

      assertExecution();

      if (
        !reconciliation ||
        reconciliation.runId !== campaignRunId ||
        reconciliation.ownershipVerified !== true ||
        reconciliation.schedulerLockedInTransaction !== true ||
        typeof reconciliation.unresolvedAttemptsPresent
          !== "boolean" ||
        reconciliation.ownershipReleaseAllowed !== false ||
        reconciliation.automaticRetryAllowed !== false ||
        reconciliation.transmissionAuthorized !== false
      ) {
        throw new Error(
          "CAMPAIGN_ATTEMPT_RECONCILIATION_UNAVAILABLE"
        );
      }

      if (reconciliation.unresolvedAttemptsPresent) {
        throw new Error(
          "CAMPAIGN_ATTEMPT_RECONCILIATION_REQUIRED"
        );
      }

      const messageDigest = pending.messageDigest;

      const attemptId = randomUUID();

      if (
        !isSkipperAuthorityGeneration(attemptId) ||
        attemptId === campaignRunId ||
        attemptId === campaignRequestId ||
        attemptId === authorityGeneration ||
        attemptId === registrationClaimId
      ) {
        throw new Error(
          "CAMPAIGN_ATTEMPT_IDENTITY_INVALID"
        );
      }

      assertExecution();

      // This is intentionally insert-only.
      //
      // A duplicate reservation, claim or attempt identity
      // rejects the operation. No existing journal row may
      // be converted into a new transmission receipt.
      //
      // A commit with an uncertain outcome must also
      // remain unavailable for automatic retry.

      const [inserted] = await transaction.execute(sql`
        INSERT INTO skipper_campaign_transmission_attempts (
          reservationId,
          attemptId,
          campaignRunId,
          campaignRequestId,
          authorityGeneration,
          registrationClaimId,
          approvalId,
          memberId,
          authorizedBy,
          messageDigest,
          journalVersion,
          campaignMetadataVersion,
          status,
          recordedAt
        )
        VALUES (
          ${reservationId},
          ${attemptId},
          ${campaignRunId},
          ${campaignRequestId},
          ${authorityGeneration},
          ${registrationClaimId},
          ${approvalId},
          ${memberId},
          ${adminUserId},
          ${messageDigest},
          1,
          2,
          'intent_recorded',
          UTC_TIMESTAMP(6)
        )
      `);

      if (
        (inserted as {
          affectedRows?: unknown;
        } | null)?.affectedRows !== 1
      ) {
        throw new Error(
          "CAMPAIGN_ATTEMPT_INSERT_UNCONFIRMED"
        );
      }

      assertExecution();

      return Object.freeze({
        reservationId,
        attemptId,
        campaignRunId,
        campaignRequestId,
        authorityGeneration,
        registrationClaimId,
        memberId,
        messageDigest,
        journalVersion: 1 as const,
        campaignMetadataVersion: 2 as const,
        status: "intent_recorded" as const,
      });

    }),
    signal
  );

  signal?.throwIfAborted();

  if (!recorded) return null;

  // A committed intent is consumed even if cancellation
  // or disablement prevents receipt delivery.
  assertExecution();

  return Object.freeze({
    ...recorded,
    commitConfirmed: true as const,
    transmissionAuthorized: false as const,
    automaticRetryAllowed: false as const,
  });
}
