import "server-only";

import { createHash } from "node:crypto";

export type CampaignMessageSubject = Readonly<{
  subject: string;
  subjectDigest: string;
  subjectDigestVersion: 1;
  subjectBindingConfirmed: true;
  untrustedContent: true;
  senderIdentityVerified: false;
  cryptographicAuthenticationVerified: false;
  replyAuthorized: false;
  notificationAuthorized: false;
  transmissionAuthorized: false;
  ownershipReleaseAllowed: false;
}>;

function record(
  input: unknown
): Record<string, unknown> | null {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) return null;

  return input as Record<string, unknown>;
}

function ownValue(
  input: object,
  key: string
): unknown {
  const descriptor =
    Object.getOwnPropertyDescriptor(input, key);

  if (
    !descriptor ||
    descriptor.enumerable !== true ||
    !Object.prototype.hasOwnProperty.call(
      descriptor, "value"
    )
  ) return undefined;

  return descriptor.value;
}

/**
 * Versioned subject consistency digest.
 *
 * This is not encryption or sender authentication.
 * Preserve the exact subject without normalization.
 */
export function deriveSkipperCampaignSubjectDigest(
  subject: string
): string | null {
  if (
    typeof subject !== "string" ||
    !subject.trim() ||
    subject.length > 998 ||
    /[\x00-\x1f\x7f]/.test(subject)
  ) return null;

  return createHash("sha256")
    .update(
      JSON.stringify([
        "skipper-campaign-message-subject-v1",
        subject,
      ]),
      "utf8"
    )
    .digest("hex");
}

/**
 * Extract a subject from full provider message payload
 * and confirm its previously validated subject digest.
 *
 * The returned subject remains untrusted correspondence.
 * This function grants no provider, reply, notification,
 * persistence or transmission authority.
 */
export function extractSkipperCampaignMessageSubject(
  input: unknown,
  expectedDigest: unknown
): CampaignMessageSubject | null {
  if (
    typeof expectedDigest !== "string" ||
    expectedDigest.length !== 64 ||
    !/^[a-f0-9]{64}$/.test(expectedDigest)
  ) return null;

  const payload = record(input);

  if (!payload) return null;

  const headers = ownValue(payload, "headers");

  if (
    !Array.isArray(headers) ||
    headers.length === 0 ||
    headers.length > 100
  ) return null;

  let subject: string | null = null;

  for (let index = 0; index < headers.length; index++) {
    const header = record(
      ownValue(headers, String(index))
    );

    if (!header) return null;

    const name = ownValue(header, "name");
    const value = ownValue(header, "value");

    if (
      typeof name !== "string" ||
      name.length === 0 ||
      name.length > 100 ||
      /[^A-Za-z0-9-]/.test(name) ||
      typeof value !== "string" ||
      value.length > 8192 ||
      /[\x00-\x1f\x7f]/.test(value)
    ) return null;

    if (name.toLowerCase() !== "subject") {
      continue;
    }

    if (subject !== null) return null;

    subject = value;
  }

  if (subject === null) return null;

  const subjectDigest =
    deriveSkipperCampaignSubjectDigest(subject);

  if (
    subjectDigest === null ||
    subjectDigest !== expectedDigest
  ) return null;

  return Object.freeze({
    subject,
    subjectDigest,
    subjectDigestVersion: 1 as const,
    subjectBindingConfirmed: true as const,
    untrustedContent: true as const,
    senderIdentityVerified: false as const,
    cryptographicAuthenticationVerified: false as const,
    replyAuthorized: false as const,
    notificationAuthorized: false as const,
    transmissionAuthorized: false as const,
    ownershipReleaseAllowed: false as const,
  });
}
