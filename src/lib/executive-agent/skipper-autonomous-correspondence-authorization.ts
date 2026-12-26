import "server-only";

import { sql } from "drizzle-orm";

import {
  parseSkipperDatabaseInteger
} from "./skipper-database-integer";

import {
  isSkipperAuthorityGeneration,
  matchesSkipperAuthorityGeneration
} from "./skipper-authority-generation";

import {
  withSkipperCommercialDb
} from "./skipper-commercial-db";

import type {
  AutomaticCorrespondenceWorkflow
} from "./skipper-automatic-correspondence-authorization";

import {
  SKIPPER_EMAIL_CONSENT_VERSION
} from "@/lib/marketplace/skipper-email-verification-store";

export type SkipperStandingAuthorization = {
  authorizedBy: number;
  authorityGeneration: string;
  authorizedAfter: number;
  enrolledAfter: number;
  effectiveAfter: number;
  mode: "autonomous";
};

/**
 * Read-only standing authorization gate.
 *
 * Does not grant authority, claim work, approve accounts,
 * or transmit correspondence.
 *
 * Must be rechecked immediately before execution.
 */
export async function getActiveSkipperStandingAuthorization(
  workflow: AutomaticCorrespondenceWorkflow,
  memberId: number,
  recipientEmail: string,
  signal?: AbortSignal
): Promise<SkipperStandingAuthorization | null> {

  if (
    process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED !== "true" ||
    process.env.SKIPPER_AUTONOMOUS_CORRESPONDENCE_ENABLED !== "true" ||
    process.env.SKIPPER_EMAIL_VERIFICATION_ENABLED !== "true"
  ) return null;

  if (
    workflow !== "registration_outreach" &&
    workflow !== "incoming_reply"
  ) return null;

  if (
    !Number.isSafeInteger(memberId) ||
    memberId <= 0
  ) return null;

  if (
    typeof recipientEmail !== "string" ||
    recipientEmail.length > 254 ||
    recipientEmail !== recipientEmail.trim().toLowerCase() ||
    !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,63}$/.test(recipientEmail)
  ) return null;

  const adminUsername =
    (process.env.ADMIN_USERNAME ?? "").trim();

  if (!adminUsername) return null;

  signal?.throwIfAborted();

  try {
    const [rows] = await withSkipperCommercialDb(
      db => db.execute(sql`
        SELECT
          a.authorizedBy,
          a.authorityGeneration,
          UNIX_TIMESTAMP(a.authorizedAt)
            AS authorizedAfter,
          UNIX_TIMESTAMP(e.enrolledAt)
            AS enrolledAfter

        FROM skipper_autonomous_correspondence_authorizations a

        INNER JOIN marketplace_users admin
          ON admin.id = a.authorizedBy

        INNER JOIN marketplace_users member
          ON member.id = ${memberId}

        INNER JOIN skipper_autonomous_correspondence_enrollments e
          ON e.memberId = member.id

        INNER JOIN skipper_correspondence_preferences p
          ON p.memberId = member.id

        INNER JOIN skipper_email_verifications v
          ON v.memberId = member.id

        WHERE a.workflow = ${workflow}
          AND a.authorityKind = 'legacy'

          AND BINARY admin.username = ${adminUsername}
          AND admin.isActive = 1
          AND admin.isApproved = 1

          AND a.revokedAt IS NULL
          AND a.suspendedAt IS NULL
          AND a.authorizedAt <= UTC_TIMESTAMP()
          AND a.expiresAt > UTC_TIMESTAMP()

          AND e.revokedAt IS NULL
          AND e.enrolledAt <= UTC_TIMESTAMP()
          AND e.consentVersion =
              ${SKIPPER_EMAIL_CONSENT_VERSION}

          AND p.suppressedAt IS NULL
          AND p.consentRecordedAt IS NOT NULL
          AND p.consentRecordedAt <= UTC_TIMESTAMP()
          AND p.consentRecordedAt = e.consentRecordedAt

          AND v.revokedAt IS NULL
          AND v.consumedAt IS NOT NULL
          AND v.createdAt <= v.consumedAt
          AND v.consumedAt < v.expiresAt
          AND v.consumedAt <= e.enrolledAt
          AND v.consentVersion = e.consentVersion

          AND e.consentRecordedAt <= v.createdAt

          AND BINARY LOWER(TRIM(member.email)) =
              BINARY ${recipientEmail}

          AND BINARY e.recipientEmail =
              BINARY ${recipientEmail}

          AND BINARY p.recipientEmail =
              BINARY ${recipientEmail}

          AND BINARY v.recipientEmail =
              BINARY ${recipientEmail}

        LIMIT 2
      `),
      signal
    );

    signal?.throwIfAborted();

    if (
      !Array.isArray(rows) ||
      rows.length !== 1
    ) return null;

    const row = rows[0] as {
      authorizedBy?: unknown;
      authorityGeneration?: unknown;
      authorizedAfter?: unknown;
      enrolledAfter?: unknown;
    };

    if (
      !isSkipperAuthorityGeneration(
        row.authorityGeneration
      )
    ) return null;

    const authorityGeneration =
      row.authorityGeneration;

    const authorizedBy = parseSkipperDatabaseInteger(row.authorizedBy);
    const authorizedAfter = parseSkipperDatabaseInteger(row.authorizedAfter);
    const enrolledAfter = parseSkipperDatabaseInteger(row.enrolledAfter);

    const now = Math.floor(Date.now() / 1000);

    if (
      !Number.isSafeInteger(authorizedBy) ||
      authorizedBy <= 0 ||
      authorizedBy > 2147483647 ||
      !Number.isSafeInteger(authorizedAfter) ||
      authorizedAfter <= 0 ||
      authorizedAfter > now ||
      !Number.isSafeInteger(enrolledAfter) ||
      enrolledAfter <= 0 ||
      enrolledAfter > now
    ) return null;

    return {
      authorizedBy,
      authorityGeneration,
      authorizedAfter,
      enrolledAfter,
      effectiveAfter: Math.max(
        authorizedAfter,
        enrolledAfter
      ),
      mode: "autonomous"
    };

  } catch {
    signal?.throwIfAborted();
    return null;
  }
}


/**
 * Revalidate previously obtained autonomous authority.
 *
 * The expected generation must originate from the
 * persisted execution claim, never from a fresh grant.
 *
 * No fallback to pilot authority is permitted.
 */
export async function revalidateSkipperStandingAuthorization(
  workflow: AutomaticCorrespondenceWorkflow,
  memberId: number,
  recipientEmail: string,
  expectedGeneration: unknown,
  signal?: AbortSignal
): Promise<SkipperStandingAuthorization | null> {
  signal?.throwIfAborted();

  if (
    !isSkipperAuthorityGeneration(expectedGeneration)
  ) return null;

  const current =
    await getActiveSkipperStandingAuthorization(
      workflow,
      memberId,
      recipientEmail,
      signal
    );

  signal?.throwIfAborted();

  if (
    !current ||
    !matchesSkipperAuthorityGeneration(
      expectedGeneration,
      current.authorityGeneration
    )
  ) return null;

  return current;
}
