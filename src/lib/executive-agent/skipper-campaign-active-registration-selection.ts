import "server-only";

import { sql } from "drizzle-orm";

import {
  withSkipperCommercialDb,
} from "./skipper-commercial-db";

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
  inspectLockedSkipperCampaignExecutionFence,
} from "./skipper-campaign-execution-fence";

export type SkipperActiveRegistrationSelection =
  | Readonly<{
      status: "disabled";
    }>
  | Readonly<{
      status: "none";
    }>
  | Readonly<{
      status: "selected";
      campaignRunId: string;
      campaignRequestId: string;
      authorityGeneration: string;
      authorizedBy: number;
      selectionOnly: true;
      transmissionAuthorized: false;
      recoveryAuthorized: false;
      ownershipReleaseAllowed: false;
    }>;

function selectionEnabled(): boolean {
  return (
    campaignRegistrationEnabled() &&
    process.env.SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED
      === "true"
  );
}

function readSingleRow(
  rows: unknown
): Record<string, unknown> | null {
  if (!Array.isArray(rows) || rows.length > 1) {
    throw new Error("CAMPAIGN_SELECTION_AMBIGUOUS");
  }

  if (rows.length === 0) return null;

  const row = rows[0];

  if (
    !row ||
    typeof row !== "object" ||
    Array.isArray(row)
  ) {
    throw new Error("CAMPAIGN_SELECTION_INVALID");
  }

  return row as Record<string, unknown>;
}

/**
 * Select the active persisted registration campaign.
 *
 * This is advisory selection only.
 * Claim, reservation and dispatch must independently
 * revalidate exact execution and campaign authority.
 *
 * No recipient discovery, queue mutation, provider
 * transmission, automatic retry or legacy fallback.
 */
export async function selectSkipperActiveRegistrationCampaign(
  runId: string,
  signal?: AbortSignal
): Promise<SkipperActiveRegistrationSelection> {
  signal?.throwIfAborted();

  if (!selectionEnabled()) {
    return Object.freeze({
      status: "disabled" as const,
    });
  }

  if (!isSkipperAuthorityGeneration(runId)) {
    throw new Error("CAMPAIGN_SELECTION_RUN_INVALID");
  }

  const adminUsername =
    (process.env.ADMIN_USERNAME ?? "").trim();

  if (!adminUsername) {
    throw new Error("CAMPAIGN_SELECTION_ADMIN_UNAVAILABLE");
  }

  function assertSelectionEnabled() {
    signal?.throwIfAborted();

    if (
      !selectionEnabled() ||
      (process.env.ADMIN_USERNAME ?? "").trim()
        !== adminUsername
    ) {
      throw new Error("CAMPAIGN_SELECTION_DISABLED");
    }
  }

  const result =
    await withSkipperCommercialDb<
      SkipperActiveRegistrationSelection
    >(
      db => db.transaction(async transaction => {
        assertSelectionEnabled();

        const fence =
          await inspectLockedSkipperCampaignExecutionFence(
            transaction,
            runId,
            signal
          );

        assertSelectionEnabled();

        if (
          !fence ||
          fence.runId !== runId ||
          fence.stage !== "registration_outreach" ||
          fence.ownershipVerified !== true ||
          fence.schedulerLockedInTransaction !== true
        ) {
          throw new Error(
            "CAMPAIGN_SELECTION_OWNERSHIP_UNVERIFIED"
          );
        }

        // Identify the existing active campaign authority
        // before checking its associated scope and journal.
        // Missing associated evidence must not be treated
        // as an ordinary empty campaign selection.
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

        assertSelectionEnabled();

        const authority = readSingleRow(authorityRows);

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
            "CAMPAIGN_SELECTION_AUTHORITY_INVALID"
          );
        }

        // Verify the exact generation against its original
        // committed governance grant and completed snapshot.
        const [scopeRows] =
          await transaction.execute(sql`
            SELECT
              s.requestId AS campaignRequestId,
              a.authorityGeneration,
              a.authorizedBy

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
              AND g.requestFingerprint =
                  s.requestFingerprint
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

        assertSelectionEnabled();

        const scope = readSingleRow(scopeRows);

        if (!scope) {
          throw new Error(
            "CAMPAIGN_SELECTION_SCOPE_UNVERIFIED"
          );
        }

        const campaignRequestId =
          scope.campaignRequestId;

        if (
          !isSkipperAuthorityGeneration(
            campaignRequestId
          ) ||
          campaignRequestId === runId ||
          campaignRequestId === generation ||
          scope.authorityGeneration !== generation ||
          parseSkipperDatabaseInteger(
            scope.authorizedBy
          ) !== authorizedBy
        ) {
          throw new Error(
            "CAMPAIGN_SELECTION_SCOPE_INVALID"
          );
        }

        assertSelectionEnabled();

        return Object.freeze({
          status: "selected" as const,
          campaignRunId: runId,
          campaignRequestId,
          authorityGeneration: generation,
          authorizedBy,
          selectionOnly: true as const,
          transmissionAuthorized: false as const,
          recoveryAuthorized: false as const,
          ownershipReleaseAllowed: false as const,
        });
      }),
      signal
    );

  assertSelectionEnabled();

  return result;
}
