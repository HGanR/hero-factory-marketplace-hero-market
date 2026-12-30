import "server-only";

import { sql } from "drizzle-orm";

import {
  isSkipperAuthorityGeneration,
} from "./skipper-authority-generation";

import {
  parseSkipperDatabaseInteger,
} from "./skipper-database-integer";

import {
  campaignRegistrationEnabled,
} from "./skipper-campaign-registration-claim";

import {
  inspectLockedSkipperCampaignIncomingExecutionFence,
  inspectLockedSkipperInterruptedIncomingFence,
  type CampaignIncomingStage,
} from "./skipper-campaign-incoming-execution-fence";

type IncomingTransaction = Parameters<
  typeof inspectLockedSkipperCampaignIncomingExecutionFence
>[0];

export type SkipperCampaignIncomingScope =
  | Readonly<{
      status: "disabled";
    }>
  | Readonly<{
      status: "none";
    }>
  | Readonly<{
      status: "selected";
      campaignRunId: string;
      stage: CampaignIncomingStage;
      campaignRequestId: string;
      authorityGeneration: string;
      initialAuthorityGeneration: string;
      authorizedBy: number;
      authorizedAfter: number;
      expiresAt: number;
      durationHours: number;
      repliesEnabled: boolean;
      notificationsEnabled: boolean;
      fingerprintVersion: 2 | 3;
      specialistConsultationEnabled: boolean;
      specialistConsultationAuthorized: false;
      scopeVerified: true;
      schedulerLockedInTransaction: true;
      incomingReadAuthorized: false;
      replyAuthorized: false;
      notificationAuthorized: false;
      transmissionAuthorized: false;
      ownershipReleaseAllowed: false;
      commitConfirmed: false;
    }>;

function incomingScopeEnabled(): boolean {
  return (
    campaignRegistrationEnabled() &&
    process.env.SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED
      === "true" &&
    process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED
      === "true"
  );
}

function singleRow(
  rows: unknown
): Record<string, unknown> | null {
  if (
    !Array.isArray(rows) ||
    rows.length > 1
  ) {
    throw new Error(
      "CAMPAIGN_INCOMING_SCOPE_AMBIGUOUS"
    );
  }

  if (rows.length === 0) return null;

  const row = rows[0];

  if (
    !row ||
    typeof row !== "object" ||
    Array.isArray(row)
  ) {
    throw new Error(
      "CAMPAIGN_INCOMING_SCOPE_INVALID"
    );
  }

  return row as Record<string, unknown>;
}

function permission(
  value: unknown
): boolean | null {
  if (value === 1 || value === "1") return true;

  if (value === 0 || value === "0") return false;

  return null;
}

/**
 * Inspect the active campaign scope under the caller's
 * existing incoming-stage transaction.
 *
 * Scope permissions are persisted policy evidence only.
 * They do not independently authorize a mailbox read,
 * reply, executive notification or provider transmission.
 *
 * No independent connection, recipient discovery,
 * mutation, legacy fallback or automatic retry.
 */
export async function
inspectLockedSkipperCampaignIncomingScope(
  transaction: IncomingTransaction,
  runId: string,
  stage: CampaignIncomingStage,
  signal?: AbortSignal
): Promise<SkipperCampaignIncomingScope> {
  return inspectIncomingScope(transaction, runId, stage, signal, false);
}

/** Scope evidence only, for the dedicated interrupted-scan transaction. */
export async function inspectLockedSkipperInterruptedIncomingScope(
  transaction: IncomingTransaction, runId: string, signal?: AbortSignal
): Promise<SkipperCampaignIncomingScope> {
  return inspectIncomingScope(transaction, runId, "incoming_sync", signal, true);
}

async function inspectIncomingScope(
  transaction: IncomingTransaction, runId: string, stage: CampaignIncomingStage,
  signal: AbortSignal | undefined, interrupted: boolean
): Promise<SkipperCampaignIncomingScope> {
  signal?.throwIfAborted();

  if (!incomingScopeEnabled()) {
    return Object.freeze({
      status: "disabled" as const,
    });
  }

  if (
    !isSkipperAuthorityGeneration(runId) ||
    (
      stage !== "incoming_sync" &&
      stage !== "incoming_replies"
    )
  ) {
    throw new Error(
      "CAMPAIGN_INCOMING_SCOPE_EXECUTION_INVALID"
    );
  }

  const adminUsername =
    (process.env.ADMIN_USERNAME ?? "").trim();

  if (!adminUsername) {
    throw new Error(
      "CAMPAIGN_INCOMING_SCOPE_ADMIN_UNAVAILABLE"
    );
  }

  function assertScopeEnabled() {
    signal?.throwIfAborted();

    if (
      !incomingScopeEnabled() ||
      (process.env.ADMIN_USERNAME ?? "").trim()
        !== adminUsername
    ) {
      throw new Error(
        "CAMPAIGN_INCOMING_SCOPE_DISABLED"
      );
    }
  }

  const fence = interrupted
    ? await inspectLockedSkipperInterruptedIncomingFence(transaction, runId, signal)
    : await inspectLockedSkipperCampaignIncomingExecutionFence(transaction, runId, stage, signal);

  assertScopeEnabled();

  if (
    !fence ||
    fence.runId !== runId ||
    fence.stage !== stage ||
    fence.ownershipVerified !== true ||
    fence.schedulerLockedInTransaction !== true
  ) {
    throw new Error(
      "CAMPAIGN_INCOMING_SCOPE_OWNERSHIP_UNVERIFIED"
    );
  }

  const [authorityRows] =
    await transaction.execute(sql`
      SELECT
        a.authorityGeneration,
        a.authorizedBy

      FROM
        skipper_autonomous_correspondence_authorizations a

      WHERE a.workflow = 'registration_outreach'
        AND a.authorityKind = 'campaign'
        AND a.revokedAt IS NULL
        AND a.suspendedAt IS NULL
        AND a.authorizedAt <= UTC_TIMESTAMP()
        AND a.expiresAt > UTC_TIMESTAMP()

      LIMIT 2
      FOR UPDATE
    `);

  assertScopeEnabled();

  const authority = singleRow(authorityRows);

  if (!authority) {
    return Object.freeze({
      status: "none" as const,
    });
  }

  const generation =
    authority.authorityGeneration;

  const authorizedBy =
    parseSkipperDatabaseInteger(
      authority.authorizedBy
    );

  if (
    !isSkipperAuthorityGeneration(generation) ||
    generation === runId ||
    !Number.isSafeInteger(authorizedBy) ||
    authorizedBy <= 0 ||
    authorizedBy > 2147483647
  ) {
    throw new Error(
      "CAMPAIGN_INCOMING_SCOPE_AUTHORITY_INVALID"
    );
  }

  const [scopeRows] =
    await transaction.execute(sql`
      SELECT
        s.requestId AS campaignRequestId,
        a.authorityGeneration,
        a.authorizedBy,

        snap.initialAuthorityGeneration,

        UNIX_TIMESTAMP(a.authorizedAt)
          AS authorizedAfter,

        UNIX_TIMESTAMP(a.expiresAt)
          AS expiresAt,

        UNIX_TIMESTAMP(UTC_TIMESTAMP())
          AS databaseNow,

        s.durationHours,
        s.repliesEnabled,
        s.notificationsEnabled,
        s.fingerprintVersion,
        s.specialistConsultationEnabled

      FROM
        skipper_autonomous_correspondence_authorizations a

      INNER JOIN skipper_campaign_authority_bindings b
        ON b.authorityGeneration =
           a.authorityGeneration

      INNER JOIN skipper_campaign_scopes s
        ON s.requestId = b.requestId

      INNER JOIN skipper_governance_requests g
        ON g.requestId = s.requestId

      INNER JOIN skipper_campaign_recipient_snapshots snap
        ON snap.requestId = s.requestId

      INNER JOIN skipper_campaign_authority_bindings initialBinding
        ON initialBinding.authorityGeneration =
           snap.initialAuthorityGeneration
        AND initialBinding.requestId = s.requestId

      INNER JOIN marketplace_users admin
        ON admin.id = a.authorizedBy

      WHERE a.workflow = 'registration_outreach'
        AND a.authorityKind = 'campaign'

        AND BINARY a.authorityGeneration =
            BINARY ${generation}

        AND a.authorizedBy = ${authorizedBy}

        AND (
          (s.fingerprintVersion = 2 AND s.specialistConsultationEnabled IS NULL)
          OR (s.fingerprintVersion = 3
            AND s.specialistConsultationEnabled IS NOT NULL
            AND s.specialistConsultationEnabled IN (0, 1))
        )
        AND s.audience = 'pending_accounts'
        AND s.adminUserId = a.authorizedBy

        AND s.durationHours BETWEEN 1 AND 720
        AND s.repliesEnabled IN (0, 1)
        AND s.notificationsEnabled IN (0, 1)

        AND g.status = 'committed'
        AND g.action = 'grant'
        AND g.workflow = 'registration_outreach'
        AND g.adminUserId = s.adminUserId
        AND g.requestFingerprint = s.requestFingerprint
        AND g.auditId IS NOT NULL
        AND g.resolvedAt IS NOT NULL
        AND g.rejectionCode IS NULL

        AND g.resultingAuthorityGeneration =
            snap.initialAuthorityGeneration

        AND snap.recipientCount > 0
        AND snap.completedAt >= a.authorizedAt
        AND snap.completedAt <= g.resolvedAt
        AND g.resolvedAt <= UTC_TIMESTAMP()

        AND TIMESTAMPDIFF(
          SECOND,
          a.authorizedAt,
          a.expiresAt
        ) = s.durationHours * 3600

        AND BINARY admin.username =
            BINARY ${adminUsername}

        AND admin.isActive = 1
        AND admin.isApproved = 1

        AND a.revokedAt IS NULL
        AND a.suspendedAt IS NULL
        AND a.authorizedAt <= UTC_TIMESTAMP()
        AND a.expiresAt > UTC_TIMESTAMP()

      LIMIT 2
      FOR UPDATE
    `);

  assertScopeEnabled();

  const scope = singleRow(scopeRows);

  if (!scope) {
    throw new Error(
      "CAMPAIGN_INCOMING_SCOPE_UNVERIFIED"
    );
  }

  const campaignRequestId =
    scope.campaignRequestId;

  const initialAuthorityGeneration =
    scope.initialAuthorityGeneration;

  const authorizedAfter =
    parseSkipperDatabaseInteger(
      scope.authorizedAfter
    );

  const expiresAt =
    parseSkipperDatabaseInteger(
      scope.expiresAt
    );

  const databaseNow =
    parseSkipperDatabaseInteger(
      scope.databaseNow
    );

  const durationHours =
    parseSkipperDatabaseInteger(
      scope.durationHours
    );

  const repliesEnabled =
    permission(scope.repliesEnabled);

  const notificationsEnabled =
    permission(scope.notificationsEnabled);

  const fingerprintVersion = parseSkipperDatabaseInteger(scope.fingerprintVersion);
  const specialistConsultationEnabled = fingerprintVersion === 2 && scope.specialistConsultationEnabled === null
    ? false
    : fingerprintVersion === 3 && !Object.is(scope.specialistConsultationEnabled, -0)
      ? permission(scope.specialistConsultationEnabled) : null;

  if (
    !isSkipperAuthorityGeneration(
      campaignRequestId
    ) ||
    !isSkipperAuthorityGeneration(
      initialAuthorityGeneration
    ) ||

    campaignRequestId === runId ||
    campaignRequestId === generation ||
    campaignRequestId === initialAuthorityGeneration ||
    initialAuthorityGeneration === runId ||

    scope.authorityGeneration !== generation ||
    parseSkipperDatabaseInteger(
      scope.authorizedBy
    ) !== authorizedBy ||

    !Number.isSafeInteger(authorizedAfter) ||
    !Number.isSafeInteger(expiresAt) ||
    !Number.isSafeInteger(databaseNow) ||
    !Number.isSafeInteger(durationHours) ||

    authorizedAfter <= 0 ||
    databaseNow < authorizedAfter ||
    expiresAt <= databaseNow ||

    durationHours < 1 ||
    durationHours > 720 ||

    expiresAt - authorizedAfter !==
      durationHours * 3600 ||

    repliesEnabled === null ||
    notificationsEnabled === null ||
    (fingerprintVersion !== 2 && fingerprintVersion !== 3) ||
    specialistConsultationEnabled === null
  ) {
    throw new Error(
      "CAMPAIGN_INCOMING_SCOPE_INVALID"
    );
  }

  assertScopeEnabled();

  return Object.freeze({
    status: "selected" as const,
    campaignRunId: runId,
    stage,
    campaignRequestId,
    authorityGeneration: generation,
    initialAuthorityGeneration,
    authorizedBy,
    authorizedAfter,
    expiresAt,
    durationHours,
    repliesEnabled,
    notificationsEnabled,
    fingerprintVersion,
    specialistConsultationEnabled,
    specialistConsultationAuthorized: false as const,
    scopeVerified: true as const,
    schedulerLockedInTransaction: true as const,
    incomingReadAuthorized: false as const,
    replyAuthorized: false as const,
    notificationAuthorized: false as const,
    transmissionAuthorized: false as const,
    ownershipReleaseAllowed: false as const,
    commitConfirmed: false as const,
  });
}
