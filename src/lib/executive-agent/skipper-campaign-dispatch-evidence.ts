import "server-only";

import { createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import { sql } from "drizzle-orm";

import {
  isSkipperAuthorityGeneration,
} from "./skipper-authority-generation";

import {
  campaignRegistrationEnabled,
} from "./skipper-campaign-registration-claim";

import {
  normalizeSkipperCampaignActiveTransmissionAuthority,
  type SkipperCampaignActiveTransmissionAuthority,
} from "./skipper-campaign-active-transmission-authority";

import {
  inspectLockedSkipperCampaignPendingReservation,
} from "./skipper-campaign-pending-reservation";

import {
  SKIPPER_REGISTRATION_TEMPLATE,
} from "./skipper-registration-outreach-template";

type DispatchTransaction = Parameters<
  typeof inspectLockedSkipperCampaignPendingReservation
>[0];

export type LockedCampaignDispatchEvidence =
  Readonly<
    SkipperCampaignActiveTransmissionAuthority & {
      reservationId: string;
      attemptId: string;
      messageDigest: string;
      raw: string;
      journalVersion: 1;
      campaignMetadataVersion: 2;
      attemptStatus: "intent_recorded";
      schedulerLockedInTransaction: true;
      commitConfirmed: false;
      transmissionAuthorized: false;
      automaticRetryAllowed: false;
      ownershipReleaseAllowed: false;
    }
  >;

const ATTEMPT_FIELDS = [
  "reservationId",
  "attemptId",
  "campaignRunId",
  "campaignRequestId",
  "authorityGeneration",
  "registrationClaimId",
  "memberId",
  "messageDigest",
  "journalVersion",
  "campaignMetadataVersion",
  "status",
  "commitConfirmed",
  "transmissionAuthorized",
  "automaticRetryAllowed",
] as const;

function snapshotAttempt(
  input: unknown
): Record<string, unknown> | null {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Reflect.ownKeys(input).length !==
      ATTEMPT_FIELDS.length
  ) return null;

  const snapshot: Record<string, unknown> =
    Object.create(null);

  for (const field of ATTEMPT_FIELDS) {
    const descriptor =
      Object.getOwnPropertyDescriptor(input, field);

    if (
      !descriptor ||
      !descriptor.enumerable ||
      !Object.prototype.hasOwnProperty.call(
        descriptor, "value"
      )
    ) return null;

    snapshot[field] = descriptor.value;
  }

  return Object.freeze(snapshot);
}

function matchesInteger(
  value: unknown,
  expected: number
): boolean {
  return value === expected ||
    value === String(expected);
}

/**
 * Verify a committed transmission intent immediately
 * before the trusted provider boundary.
 *
 * Requires a caller-owned active transaction.
 *
 * The pending reservation inspector locks scheduler
 * ownership first and revalidates current authority,
 * consent, recipient eligibility and reserved content.
 *
 * The exact committed attempt is then locked and
 * verified against an independently prepared message.
 *
 * IMPORTANT:
 * This read-only result is not a dispatch permit.
 * An existing attempt receipt must never be reused
 * to initiate another provider request.
 *
 * The future provider coordinator must obtain a fresh
 * attempt within the same invocation, enforce single
 * dispatch and handle uncertain outcomes without retry.
 *
 * No independent connection, provider calls, mutation,
 * ownership release or commit authority.
 */
export async function
inspectLockedSkipperCampaignDispatchEvidence(
  transaction: DispatchTransaction,
  authorityInput: unknown,
  attemptInput: unknown,
  signal?: AbortSignal
): Promise<LockedCampaignDispatchEvidence | null> {
  signal?.throwIfAborted();

  if (!campaignRegistrationEnabled()) return null;

  const authority =
    normalizeSkipperCampaignActiveTransmissionAuthority(
      authorityInput
    );

  const attempt = snapshotAttempt(attemptInput);

  if (!authority || !attempt) return null;

  const {
    campaignRunId,
    campaignRequestId,
    authorityGeneration,
    registrationClaimId,
    adminUserId,
    approvalId,
    memberId,
    recipientEmail,
  } = authority;

  const {
    reservationId,
    attemptId,
    messageDigest,
  } = attempt;

  const expectedReservationId =
    "skipper-" + createHash("sha256")
      .update(JSON.stringify([
        memberId,
        "initial"
      ]))
      .digest("hex");

  if (
    typeof reservationId !== "string" ||
    reservationId !== expectedReservationId ||

    typeof attemptId !== "string" ||
    !isSkipperAuthorityGeneration(attemptId) ||
    attemptId === campaignRunId ||
    attemptId === campaignRequestId ||
    attemptId === authorityGeneration ||
    attemptId === registrationClaimId ||

    typeof messageDigest !== "string" ||
    !/^[a-f0-9]{64}$/.test(messageDigest) ||

    attempt.campaignRunId !== campaignRunId ||
    attempt.campaignRequestId !== campaignRequestId ||
    attempt.authorityGeneration !== authorityGeneration ||
    attempt.registrationClaimId !== registrationClaimId ||
    attempt.memberId !== memberId ||

    attempt.journalVersion !== 1 ||
    attempt.campaignMetadataVersion !== 2 ||
    attempt.status !== "intent_recorded" ||
    attempt.commitConfirmed !== true ||
    attempt.transmissionAuthorized !== false ||
    attempt.automaticRetryAllowed !== false
  ) return null;

  // Prepare only the approved fixed registration message.
  // No subject, body or recipient overrides are accepted.

  const {
    subject,
    bodyText,
    purpose,
  } = SKIPPER_REGISTRATION_TEMPLATE;

  if (
    purpose !== "initial_outreach" ||

    typeof subject !== "string" ||
    !subject.trim() ||
    /[\x00-\x1f\x7f]/.test(subject) ||

    typeof bodyText !== "string" ||
    !bodyText.trim() ||
    bodyText.includes("\x00") ||
    Buffer.byteLength(bodyText, "utf8") > 65536 ||

    !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,63}$/
      .test(recipientEmail)
  ) return null;

  const expectedDigest = createHash("sha256")
    .update(JSON.stringify([
      "skipper-campaign-message-v1",
      recipientEmail,
      subject,
      bodyText,
      purpose
    ]), "utf8")
    .digest("hex");

  if (expectedDigest !== messageDigest) return null;

  const encodedSubject =
    "=?UTF-8?B?" +
    Buffer.from(subject, "utf8").toString("base64") +
    "?=";

  // Refuse an oversized encoded-word rather than
  // constructing an invalid or truncated mail header.

  if (encodedSubject.length > 75) return null;

  const encodedBody = Buffer.from(
    bodyText, "utf8"
  ).toString("base64");

  const raw = Buffer.from([
    "To: " + recipientEmail,
    "Subject: " + encodedSubject,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    encodedBody.match(/.{1,76}/g)?.join("\r\n") ?? "",
  ].join("\r\n"), "utf8").toString("base64url");

  signal?.throwIfAborted();

  // The scheduler and current eligibility are verified
  // before the attempt journal is inspected.

  const pending =
    await inspectLockedSkipperCampaignPendingReservation(
      transaction,
      authority,
      reservationId,
      signal
    );

  signal?.throwIfAborted();

  if (
    !campaignRegistrationEnabled() ||
    !pending ||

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
    pending.messageDigest !== messageDigest ||
    pending.schedulerLockedInTransaction !== true ||
    pending.transmissionAuthorized !== false ||
    pending.commitConfirmed !== false
  ) return null;

  const [rows] = await transaction.execute(sql`
    SELECT
      j.reservationId,
      j.attemptId,
      j.campaignRunId,
      j.campaignRequestId,
      j.authorityGeneration,
      j.registrationClaimId,
      j.approvalId,
      j.memberId,
      j.authorizedBy,
      j.messageDigest,
      j.journalVersion,
      j.campaignMetadataVersion,
      j.status AS attemptStatus,
      j.recordedAt,
      j.providerAcceptedAt,
      j.providerMessageId,
      j.providerThreadId,
      j.reviewedAt,
      j.outcomeCode

    FROM skipper_campaign_transmission_attempts j

    INNER JOIN skipper_registration_outreach_queue q
      ON q.memberId = j.memberId

      AND BINARY q.campaignRunId =
          BINARY j.campaignRunId

      AND BINARY q.campaignRequestId =
          BINARY j.campaignRequestId

      AND BINARY q.authorityGeneration =
          BINARY j.authorityGeneration

      AND BINARY q.claimId =
          BINARY j.registrationClaimId

      AND BINARY q.reservationId =
          BINARY j.reservationId

    WHERE BINARY j.reservationId =
          BINARY ${reservationId}

      AND BINARY j.attemptId =
          BINARY ${attemptId}

      AND BINARY j.campaignRunId =
          BINARY ${campaignRunId}

      AND BINARY j.campaignRequestId =
          BINARY ${campaignRequestId}

      AND BINARY j.authorityGeneration =
          BINARY ${authorityGeneration}

      AND BINARY j.registrationClaimId =
          BINARY ${registrationClaimId}

      AND BINARY j.approvalId =
          BINARY ${approvalId}

      AND j.memberId = ${memberId}
      AND j.authorizedBy = ${adminUserId}

      AND BINARY j.messageDigest =
          BINARY ${messageDigest}

      AND j.journalVersion = 1
      AND j.campaignMetadataVersion = 2
      AND j.status = 'intent_recorded'

      AND j.recordedAt IS NOT NULL
      AND j.recordedAt <= UTC_TIMESTAMP(6)

      AND j.providerAcceptedAt IS NULL
      AND j.providerMessageId IS NULL
      AND j.providerThreadId IS NULL
      AND j.reviewedAt IS NULL
      AND j.outcomeCode IS NULL

      AND q.status = 'processing'
      AND q.claimedAt IS NOT NULL
      AND q.claimedAt <= j.recordedAt
      AND q.completedAt IS NULL

    LIMIT 2
    FOR UPDATE
  `);

  signal?.throwIfAborted();

  if (
    !campaignRegistrationEnabled() ||
    !Array.isArray(rows) ||
    rows.length !== 1
  ) return null;

  const value = rows[0];

  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) return null;

  const row = value as Record<string, unknown>;

  if (
    row.reservationId !== reservationId ||
    row.attemptId !== attemptId ||
    row.campaignRunId !== campaignRunId ||
    row.campaignRequestId !== campaignRequestId ||
    row.authorityGeneration !== authorityGeneration ||
    row.registrationClaimId !== registrationClaimId ||
    row.approvalId !== approvalId ||

    !matchesInteger(row.memberId, memberId) ||
    !matchesInteger(row.authorizedBy, adminUserId) ||

    row.messageDigest !== messageDigest ||
    !matchesInteger(row.journalVersion, 1) ||
    !matchesInteger(row.campaignMetadataVersion, 2) ||

    row.attemptStatus !== "intent_recorded" ||
    row.recordedAt == null ||
    row.providerAcceptedAt !== null ||
    row.providerMessageId !== null ||
    row.providerThreadId !== null ||
    row.reviewedAt !== null ||
    row.outcomeCode !== null
  ) return null;

  signal?.throwIfAborted();

  if (!campaignRegistrationEnabled()) return null;

  return Object.freeze({
    ...authority,
    reservationId,
    attemptId,
    messageDigest,
    raw,
    journalVersion: 1 as const,
    campaignMetadataVersion: 2 as const,
    attemptStatus: "intent_recorded" as const,
    schedulerLockedInTransaction: true as const,
    commitConfirmed: false as const,
    transmissionAuthorized: false as const,
    automaticRetryAllowed: false as const,
    ownershipReleaseAllowed: false as const,
  });
}
