import "server-only";

import { createHash } from "node:crypto";

const DOMAIN =
  "SKIPPER_CAMPAIGN_RECOVERY_EVIDENCE";

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

const HEX = /^[a-f0-9]{64}$/;

const PROVIDER_ID =
  /^[A-Za-z0-9_-]{1,191}$/;

const TIMESTAMP =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

const KEYS = [
  "campaignRequestId",
  "authorityGeneration",
  "registrationClaimId",
  "reservationId",
  "memberId",
  "originalAdministratorId",
  "recipientEmail",
  "approvalId",
  "requestFingerprint",
  "auditId",
  "claimedAt",
  "reviewedAt",
  "selectedAt",
  "boundAt",
  "snapshotCompletedAt",
  "sentAt",
  "gmailMessageId",
  "gmailThreadId",
  "queueStatus",
  "authorizationMode",
  "notificationStatus",
  "purpose",
  "reconciliationRequired",
  "fingerprintVersion",
  "campaignMetadataVersion",
] as const;

export type CampaignRecoveryProjection = {
  campaignRequestId: string;
  authorityGeneration: string;
  registrationClaimId: string;
  reservationId: string;
  memberId: number;
  originalAdministratorId: number;
  recipientEmail: string;
  approvalId: string;
  requestFingerprint: string;
  auditId: string;
  claimedAt: string;
  reviewedAt: string;
  selectedAt: string;
  boundAt: string;
  snapshotCompletedAt: string;
  sentAt: string;
  gmailMessageId: string;
  gmailThreadId: string;
  queueStatus: "review";
  authorizationMode: "campaign_registration";
  notificationStatus: "SENT";
  purpose: "initial_outreach";
  reconciliationRequired: false;
  fingerprintVersion: 2 | 3;
  campaignMetadataVersion: 1;
};

function invalid(): never {
  throw new Error(
    "INVALID_CAMPAIGN_RECOVERY_PROJECTION"
  );
}

function uuid(value: unknown): boolean {
  return (
    typeof value === "string" &&
    value.length === 36 &&
    UUID.test(value)
  );
}

function providerId(value: unknown): boolean {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= 191 &&
    !/[^A-Za-z0-9_-]/.test(value) &&
    PROVIDER_ID.test(value)
  );
}

function timestamp(value: unknown): boolean {
  if (
    typeof value !== "string" ||
    value.length !== 27 ||
    !TIMESTAMP.test(value)
  ) return false;

  if (Number(value.slice(0, 4)) < 1000) {
    return false;
  }

  const milliseconds =
    value.slice(0, 23) + "Z";

  const parsed = Date.parse(milliseconds);

  return (
    Number.isFinite(parsed) &&
    new Date(parsed).toISOString() === milliseconds
  );
}

function positiveInteger(
  value: unknown
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0
  );
}

/**
 * Strict bounded evidence projection.
 *
 * Input must originate from persisted records
 * selected under a caller-owned transaction.
 *
 * This function validates structure and chronology.
 * It does not establish database provenance,
 * administrator authorization, worker quiescence
 * or provider acceptance independently.
 */
export function normalizeCampaignRecoveryProjection(
  input: unknown
): Readonly<CampaignRecoveryProjection> {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) invalid();

  const prototype = Object.getPrototypeOf(input);

  if (
    prototype !== Object.prototype &&
    prototype !== null
  ) invalid();

  if (
    Reflect.ownKeys(input).length !== KEYS.length
  ) invalid();

  const copy: Record<string, unknown> =
    Object.create(null);

  for (const key of KEYS) {
    const descriptor =
      Object.getOwnPropertyDescriptor(input, key);

    if (
      !descriptor ||
      !descriptor.enumerable ||
      !("value" in descriptor)
    ) invalid();

    copy[key] = descriptor.value;
  }

  const evidence =
    copy as CampaignRecoveryProjection;

  const identities = [
    evidence.campaignRequestId,
    evidence.authorityGeneration,
    evidence.registrationClaimId,
  ];

  if (
    !identities.every(uuid) ||
    new Set(identities).size !== identities.length ||
    !uuid(evidence.auditId)
  ) invalid();

  if (
    !positiveInteger(evidence.memberId) ||
    !positiveInteger(
      evidence.originalAdministratorId
    ) ||
    evidence.originalAdministratorId > 2147483647
  ) invalid();

  const expectedReservation =
    "skipper-" + createHash("sha256")
      .update(JSON.stringify([
        evidence.memberId,
        "initial",
      ]))
      .digest("hex");

  if (
    evidence.reservationId !== expectedReservation ||
    evidence.approvalId !==
      "standing-" + evidence.registrationClaimId
  ) invalid();

  if (
    typeof evidence.recipientEmail !== "string" ||
    evidence.recipientEmail.length < 3 ||
    evidence.recipientEmail.length > 254 ||
    evidence.recipientEmail !==
      evidence.recipientEmail.trim().toLowerCase() ||
    /[\s\x00-\x1f\x7f]/.test(
      evidence.recipientEmail
    ) ||
    !/^[^@]+@[^@]+$/.test(
      evidence.recipientEmail
    )
  ) invalid();

  if (
    typeof evidence.requestFingerprint !== "string" ||
    evidence.requestFingerprint.length !== 64 ||
    !HEX.test(evidence.requestFingerprint)
  ) invalid();

  const timestamps = [
    evidence.claimedAt,
    evidence.reviewedAt,
    evidence.selectedAt,
    evidence.boundAt,
    evidence.snapshotCompletedAt,
    evidence.sentAt,
  ];

  if (!timestamps.every(timestamp)) invalid();

  if (
    evidence.reviewedAt < evidence.claimedAt ||
    evidence.selectedAt >
      evidence.snapshotCompletedAt ||
    evidence.snapshotCompletedAt >
      evidence.claimedAt ||
    evidence.boundAt > evidence.claimedAt ||
    evidence.sentAt < evidence.claimedAt
  ) invalid();

  if (
    !providerId(evidence.gmailMessageId) ||
    !providerId(evidence.gmailThreadId)
  ) invalid();

  if (
    evidence.queueStatus !== "review" ||
    evidence.authorizationMode !==
      "campaign_registration" ||
    evidence.notificationStatus !== "SENT" ||
    evidence.purpose !== "initial_outreach" ||
    evidence.reconciliationRequired !== false ||
    (evidence.fingerprintVersion !== 2 && evidence.fingerprintVersion !== 3) ||
    evidence.campaignMetadataVersion !== 1
  ) invalid();

  return Object.freeze(evidence);
}

/**
 * Deterministic, versioned campaign evidence digest.
 *
 * Uses a fixed field order and bounded scalar values.
 * No unrestricted metadata or message content.
 *
 * A digest is not proof of provenance by itself.
 * The coordinator must obtain the projection from
 * the same transaction as correction and journaling.
 */
export function createCampaignRecoveryEvidenceDigest(
  input: unknown
): string {
  const evidence =
    normalizeCampaignRecoveryProjection(input);

  const canonical = JSON.stringify({
    domain: DOMAIN,
    evidenceProjectionVersion: 1,
    policyVersion: 1,
    evidence,
  });

  return createHash("sha256")
    .update(canonical, "utf8")
    .digest("hex");
}
