import "server-only";

import { sql } from "drizzle-orm";

import {
  withSkipperCommercialDb,
} from "./skipper-commercial-db";

import {
  createGovernanceFingerprint,
  type GovernanceFingerprintInput,
} from "./skipper-governance-fingerprint";

import {
  parseSkipperDatabaseInteger,
} from "./skipper-database-integer";

import {
  validateGovernanceReconciliationEvidence,
  type GovernanceReconciliationEvidence,
} from "./skipper-governance-reconciliation-evidence";

import {
  verifyHistoricalGovernanceAudit,
  type VerifiedHistoricalGovernanceAudit,
} from "./skipper-governance-historical-audit";

export type AuthenticatedGovernanceReconciliation =
  | Exclude<
      GovernanceReconciliationEvidence,
      { status: "committed" }
    >
  | VerifiedHistoricalGovernanceAudit;

function extractRows(result: unknown): unknown[] {
  if (
    !Array.isArray(result) ||
    !Array.isArray(result[0])
  ) {
    throw new Error(
      "INVALID_RECONCILIATION_STORAGE_RESPONSE"
    );
  }

  return result[0];
}

function confirmExecutive(
  rows: unknown[],
  adminUserId: number
): void {
  const row = rows[0];

  if (
    rows.length !== 1 ||
    !row ||
    typeof row !== "object" ||
    Array.isArray(row) ||
    parseSkipperDatabaseInteger(
      (row as Record<string, unknown>).id
    ) !== adminUserId
  ) {
    throw new Error(
      "EXECUTIVE_AUTHORITY_REQUIRED"
    );
  }
}

/**
 * Retrieves historical governance evidence.
 *
 * The caller must supply an administrator identity
 * derived from authenticated server-side credentials.
 *
 * Executive eligibility is independently revalidated
 * against database storage.
 *
 * This service performs no authority mutations,
 * no journal finalization, no automatic retries,
 * and no execution authorization.
 */
export async function reconcileGovernanceRequest(
  authenticatedAdminUserId: number,
  input: GovernanceFingerprintInput,
  signal?: AbortSignal
): Promise<AuthenticatedGovernanceReconciliation> {
  signal?.throwIfAborted();

  if (
    !Number.isSafeInteger(authenticatedAdminUserId) ||
    authenticatedAdminUserId <= 0 ||
    authenticatedAdminUserId > 2147483647
  ) {
    throw new Error("INVALID_ADMINISTRATOR");
  }

  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    throw new Error("INVALID_GOVERNANCE_REQUEST");
  }

  const reviewed = Object.freeze({
    ...input,
    ...(input.campaignScope !== undefined
      ? {
          campaignScope: Object.freeze({
            ...input.campaignScope
          })
        }
      : {})
  });

  if (
    reviewed.adminUserId !== authenticatedAdminUserId
  ) {
    throw new Error("EXECUTIVE_AUTHORITY_REQUIRED");
  }

  createGovernanceFingerprint(reviewed);

  const adminUsername =
    (process.env.ADMIN_USERNAME ?? "").trim();

  if (!adminUsername) {
    throw new Error(
      "EXECUTIVE_IDENTITY_UNAVAILABLE"
    );
  }

  signal?.throwIfAborted();

  // Request-local evidence provenance.
  const captured: {
    value: AuthenticatedGovernanceReconciliation | null;
  } = { value: null };

  let adapterEntered = false;
  let transactionEntered = false;
  let invalidInvocation = false;

  function capture(
    value: AuthenticatedGovernanceReconciliation
  ): AuthenticatedGovernanceReconciliation {
    signal?.throwIfAborted();

    if (
      invalidInvocation ||
      captured.value !== null ||
      !Object.isFrozen(value)
    ) {
      throw new Error(
        "UNCONFIRMED_RECONCILIATION_OUTCOME"
      );
    }

    captured.value = value;
    return value;
  }

  const evidence = await withSkipperCommercialDb(
    async db => {
      if (adapterEntered) {
        invalidInvocation = true;
        throw new Error(
          "UNCONFIRMED_RECONCILIATION_OUTCOME"
        );
      }

      adapterEntered = true;
      signal?.throwIfAborted();

      return db.transaction(async tx => {
        if (transactionEntered) {
          invalidInvocation = true;
          throw new Error(
            "UNCONFIRMED_RECONCILIATION_OUTCOME"
          );
        }

        transactionEntered = true;
        signal?.throwIfAborted();

        // Preserve the governance lock order:
        // executive identity, journal, historical audit.

        const admins = extractRows(
          await tx.execute(sql`
            SELECT id
            FROM marketplace_users
            WHERE id = ${authenticatedAdminUserId}
              AND BINARY username =
                  BINARY ${adminUsername}
              AND isActive = 1
              AND isApproved = 1
            LIMIT 2
            FOR UPDATE
          `)
        );

        signal?.throwIfAborted();

        confirmExecutive(
          admins,
          authenticatedAdminUserId
        );

        const journalRows = extractRows(
          await tx.execute(sql`
            SELECT
              requestId,
              adminUserId,
              workflow,
              action,
              requestFingerprint,
              expectedAuthorityGeneration,
              status,
              auditId,
              resultingAuthorityGeneration,
              rejectionCode,
              UNIX_TIMESTAMP(createdAt)
                AS createdAfter,
              UNIX_TIMESTAMP(resolvedAt)
                AS resolvedAfter,
              UNIX_TIMESTAMP(UTC_TIMESTAMP())
                AS databaseNow
            FROM skipper_governance_requests
            WHERE requestId = ${reviewed.requestId}
              AND adminUserId =
                  ${authenticatedAdminUserId}
            LIMIT 2
            FOR UPDATE
          `)
        );

        signal?.throwIfAborted();

        const journal =
          validateGovernanceReconciliationEvidence(
            reviewed,
            journalRows,
            signal
          );

        // Missing and pending remain uncertain.
        // Rejected evidence does not authorize retries.
        if (journal.status !== "committed") {
          signal?.throwIfAborted();
          return capture(journal);
        }

        const auditRows = extractRows(
          await tx.execute(sql`
            SELECT
              id,
              adminUserId,
              prompt,
              toolName,
              actionType,
              targetType,
              targetId,
              inputJson,
              outputJson,
              approvalStatus,
              UNIX_TIMESTAMP(createdAt)
                AS createdAfter
            FROM executive_agent_audit_logs
            WHERE id = ${journal.auditId}
              AND adminUserId =
                  ${authenticatedAdminUserId}
            LIMIT 2
            FOR UPDATE
          `)
        );

        signal?.throwIfAborted();

        const verified =
          verifyHistoricalGovernanceAudit(
            reviewed,
            journalRows,
            auditRows,
            signal
          );

        signal?.throwIfAborted();

        if (reviewed.campaignScope !== undefined) {
          const scope = reviewed.campaignScope;

          const rows = extractRows(
            await tx.execute(sql`
              SELECT
                s.requestId,
                s.requestFingerprint,
                s.fingerprintVersion,
                s.adminUserId,
                s.audience,
                s.durationHours,
                s.repliesEnabled,
                s.notificationsEnabled,
                b.authorityGeneration,
                b.requestId AS boundRequestId
              FROM skipper_campaign_scopes s
              INNER JOIN skipper_campaign_authority_bindings b
                ON b.requestId = s.requestId
              WHERE s.requestId = ${reviewed.requestId}
                AND b.authorityGeneration =
                    ${journal.resultingAuthorityGeneration}
              LIMIT 2
              FOR UPDATE
            `)
          );

          signal?.throwIfAborted();

          const row = rows[0];

          if (
            rows.length !== 1 ||
            !row ||
            typeof row !== "object" ||
            Array.isArray(row)
          ) {
            throw new Error(
              "CAMPAIGN_RECONCILIATION_UNAVAILABLE"
            );
          }

          const stored = row as Record<string, unknown>;

          if (
            stored.requestId !== reviewed.requestId ||
            stored.boundRequestId !== reviewed.requestId ||
            stored.requestFingerprint !==
              createGovernanceFingerprint(reviewed) ||
            parseSkipperDatabaseInteger(
              stored.fingerprintVersion
            ) !== 2 ||
            parseSkipperDatabaseInteger(
              stored.adminUserId
            ) !== authenticatedAdminUserId ||
            stored.audience !== scope.audience ||
            parseSkipperDatabaseInteger(
              stored.durationHours
            ) !== scope.durationHours ||
            parseSkipperDatabaseInteger(
              stored.repliesEnabled
            ) !== (scope.replies ? 1 : 0) ||
            parseSkipperDatabaseInteger(
              stored.notificationsEnabled
            ) !== (scope.notify ? 1 : 0) ||
            stored.authorityGeneration !==
              journal.resultingAuthorityGeneration
          ) {
            throw new Error(
              "CAMPAIGN_RECONCILIATION_MISMATCH"
            );
          }

          signal?.throwIfAborted();
        }

        // Independently classify registration lifecycle
        // transitions using persistent generation bindings.
        // Never trust the historical classification alone.
        if (
          reviewed.workflow === "registration_outreach" &&
          reviewed.action !== "grant"
        ) {
          const previousGeneration =
            reviewed.expectedAuthorityGeneration;

          const resultingGeneration =
            journal.resultingAuthorityGeneration;

          const rows = extractRows(
            await tx.execute(sql`
              SELECT
                authorityGeneration,
                requestId
              FROM skipper_campaign_authority_bindings
              WHERE authorityGeneration IN (
                ${previousGeneration},
                ${resultingGeneration}
              )
              LIMIT 3
              FOR UPDATE
            `)
          );

          signal?.throwIfAborted();

          // Historical audit structure has already been
          // independently validated above.
          const auditRow =
            auditRows[0] as Record<string, unknown>;

          const decision = JSON.parse(
            auditRow.inputJson as string
          ) as Record<string, unknown>;

          const campaign =
            decision.authorityKind === "campaign";

          if (!campaign) {
            if (rows.length !== 0) {
              throw new Error(
                "CAMPAIGN_CLASSIFICATION_MISMATCH"
              );
            }
          } else {
            if (rows.length !== 2) {
              throw new Error(
                "CAMPAIGN_LIFECYCLE_BINDINGS_UNAVAILABLE"
              );
            }

            const generations = new Set<string>();

            for (const row of rows) {
              if (
                !row ||
                typeof row !== "object" ||
                Array.isArray(row)
              ) {
                throw new Error(
                  "CAMPAIGN_LIFECYCLE_BINDINGS_MISMATCH"
                );
              }

              const binding =
                row as Record<string, unknown>;

              const generation =
                binding.authorityGeneration;

              if (
                typeof generation !== "string" ||
                (
                  generation !== previousGeneration &&
                  generation !== resultingGeneration
                ) ||
                generations.has(generation) ||
                binding.requestId !==
                  decision.campaignRequestId
              ) {
                throw new Error(
                  "CAMPAIGN_LIFECYCLE_BINDINGS_MISMATCH"
                );
              }

              generations.add(generation);
            }

            if (
              previousGeneration === null ||
              !generations.has(previousGeneration) ||
              !generations.has(resultingGeneration)
            ) {
              throw new Error(
                "CAMPAIGN_LIFECYCLE_BINDINGS_MISMATCH"
              );
            }

            // Campaign lifecycle reconciliation remains
            // blocked until the original grant and its
            // permissions are independently verified.
            throw new Error(
              "CAMPAIGN_ORIGINAL_GRANT_VERIFICATION_REQUIRED"
            );
          }

          signal?.throwIfAborted();
        }

        return capture(verified);
      });
    },
    signal
  );

  signal?.throwIfAborted();

  if (
    invalidInvocation ||
    !adapterEntered ||
    !transactionEntered ||
    captured.value === null ||
    evidence !== captured.value ||
    !Object.isFrozen(captured.value)
  ) {
    throw new Error(
      "UNCONFIRMED_RECONCILIATION_OUTCOME"
    );
  }

  signal?.throwIfAborted();

  return captured.value;
}
