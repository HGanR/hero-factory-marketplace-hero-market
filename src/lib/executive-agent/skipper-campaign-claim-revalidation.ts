import "server-only";

import { sql } from "drizzle-orm";

import {
  withSkipperCommercialDb
} from "./skipper-commercial-db";

import {
  isSkipperAuthorityGeneration
} from "./skipper-authority-generation";

import {
  campaignRegistrationEnabled
} from "./skipper-campaign-registration-claim";

import {
  revalidateSkipperCampaignAuthorization
} from "./skipper-campaign-authorization";

import type {
  SkipperCampaignClaim
} from "./skipper-campaign-registration-claim";

/**
 * Read the persisted claim identity and generation.
 * Never infer ownership from caller-provided authority.
 */
async function readPersistedCampaignClaim(
  memberId: number,
  recipientEmail: string,
  claimId: string,
  signal?: AbortSignal
): Promise<Readonly<{
  campaignRequestId: string;
  authorityGeneration: string;
}> | null> {
  signal?.throwIfAborted();

  const [rows] = await withSkipperCommercialDb(
    db => db.execute(sql`
      SELECT
        q.campaignRequestId,
        q.authorityGeneration,
        q.claimId,
        r.recipientEmail

      FROM skipper_registration_outreach_queue q

      INNER JOIN skipper_campaign_recipients r
        ON r.requestId = q.campaignRequestId
        AND r.memberId = q.memberId

      INNER JOIN marketplace_users member
        ON member.id = q.memberId

      WHERE q.memberId = ${memberId}
        AND q.claimId = ${claimId}
        AND q.status = 'processing'
        AND q.claimedAt IS NOT NULL
        AND q.claimedAt <= UTC_TIMESTAMP()
        AND q.completedAt IS NULL
        AND q.dueAt <= UTC_TIMESTAMP()

        AND q.campaignRequestId IS NOT NULL
        AND q.authorityGeneration IS NOT NULL

        AND member.isApproved = 0
        AND BINARY member.email =
            BINARY ${recipientEmail}
        AND BINARY r.recipientEmail =
            BINARY ${recipientEmail}

      LIMIT 2
    `),
    signal
  );

  signal?.throwIfAborted();

  if (!Array.isArray(rows) || rows.length !== 1) {
    return null;
  }

  const value = rows[0];

  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) return null;

  const row = value as {
    campaignRequestId?: unknown;
    authorityGeneration?: unknown;
    claimId?: unknown;
    recipientEmail?: unknown;
  };

  if (
    typeof row.campaignRequestId !== "string" ||
    typeof row.authorityGeneration !== "string" ||
    !isSkipperAuthorityGeneration(row.campaignRequestId) ||
    !isSkipperAuthorityGeneration(row.authorityGeneration) ||
    row.campaignRequestId === row.authorityGeneration ||
    row.campaignRequestId === claimId ||
    row.authorityGeneration === claimId ||
    row.claimId !== claimId ||
    row.recipientEmail !== recipientEmail
  ) return null;

  return Object.freeze({
    campaignRequestId: row.campaignRequestId,
    authorityGeneration: row.authorityGeneration
  });
}

/**
 * Revalidate persisted ownership and exact campaign authority.
 *
 * No mutation, transmission, fallback or automatic retry.
 */
export async function revalidateSkipperCampaignClaim(
  memberId: number,
  recipientEmail: string,
  claimId: string,
  signal?: AbortSignal
): Promise<SkipperCampaignClaim | null> {
  signal?.throwIfAborted();

  if (
    !campaignRegistrationEnabled() ||
    !Number.isSafeInteger(memberId) ||
    memberId <= 0 ||
    !isSkipperAuthorityGeneration(claimId) ||
    typeof recipientEmail !== "string" ||
    recipientEmail.length < 3 ||
    recipientEmail.length > 254 ||
    recipientEmail !== recipientEmail.trim().toLowerCase() ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail) ||
    /[\x00-\x1f\x7f]/.test(recipientEmail)
  ) return null;

  const persisted = await readPersistedCampaignClaim(
    memberId,
    recipientEmail,
    claimId,
    signal
  );

  signal?.throwIfAborted();

  if (!persisted || !campaignRegistrationEnabled()) {
    return null;
  }

  const authority =
    await revalidateSkipperCampaignAuthorization(
      persisted.campaignRequestId,
      memberId,
      recipientEmail,
      persisted.authorityGeneration,
      signal
    );

  signal?.throwIfAborted();

  if (
    !authority ||
    authority.campaignRequestId !==
      persisted.campaignRequestId ||
    authority.authorityGeneration !==
      persisted.authorityGeneration ||
    !Number.isSafeInteger(authority.authorizedBy) ||
    authority.authorizedBy <= 0 ||
    authority.authorizedBy > 2147483647 ||
    !campaignRegistrationEnabled()
  ) return null;

  // Confirm the persisted claim did not change while
  // its executive authorization was being checked.
  const confirmed = await readPersistedCampaignClaim(
    memberId,
    recipientEmail,
    claimId,
    signal
  );

  signal?.throwIfAborted();

  if (
    !confirmed ||
    confirmed.campaignRequestId !==
      persisted.campaignRequestId ||
    confirmed.authorityGeneration !==
      persisted.authorityGeneration ||
    !campaignRegistrationEnabled()
  ) return null;

  return Object.freeze({
    campaignRequestId: persisted.campaignRequestId,
    authorityGeneration: persisted.authorityGeneration,
    authorizedBy: authority.authorizedBy,
    memberId,
    recipientEmail,
    claimId
  });
}
