import "server-only";

import { sql } from "drizzle-orm";

import {
  createGovernanceFingerprint,
  snapshotGovernanceFingerprintInput,
  matchesStoredCampaignPermission,
  campaignPermissionRecord,
  matchesGovernanceFingerprint,
  type GovernanceFingerprintInput
} from "./skipper-governance-fingerprint";

import {
  parseSkipperDatabaseInteger
} from "./skipper-database-integer";

type JournalTransaction = {
  execute(query: ReturnType<typeof sql>):
    Promise<unknown>;
};

export type LockedGovernanceRequest = Readonly<{
  requestId: string;
  adminUserId: number;
  workflow: GovernanceFingerprintInput["workflow"];
  action: GovernanceFingerprintInput["action"];
  requestFingerprint: string;
  expectedAuthorityGeneration: string | null;
  status: "pending";
}>;

/**
 * Must execute inside the same transaction that
 * will perform the authority mutation and audit.
 *
 * The returned object is evidence of a successful
 * locked read, not independent execution authority.
 *
 * Caller must retain the transaction until the
 * journal outcome and authority mutation commit.
 */
export async function lockPendingGovernanceRequest(
  tx: JournalTransaction,
  input: GovernanceFingerprintInput,
  signal?: AbortSignal
): Promise<LockedGovernanceRequest> {
  signal?.throwIfAborted();

  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    throw new Error("INVALID_GOVERNANCE_REQUEST");
  }

  const reviewed = snapshotGovernanceFingerprintInput(input);

  function assertConsultationConfigured() {
    signal?.throwIfAborted();
    if (reviewed.campaignScope !== undefined &&
        campaignPermissionRecord(reviewed.campaignScope).fingerprintVersion === 3 &&
        process.env.SKIPPER_CAMPAIGN_SPECIALIST_GOVERNANCE_ENABLED !== "true") {
      throw new Error("CAMPAIGN_CONSULTATION_PERSISTENCE_NOT_READY");
    }
  }
  assertConsultationConfigured();

  const expectedFingerprint =
    createGovernanceFingerprint(reviewed);

  const executiveUsername =
    process.env.ADMIN_USERNAME?.trim();

  if (!executiveUsername) {
    throw new Error(
      "EXECUTIVE_IDENTITY_UNAVAILABLE"
    );
  }

  signal?.throwIfAborted();

  const administratorResult =
    await tx.execute(sql`
      SELECT id
      FROM marketplace_users
      WHERE id = ${reviewed.adminUserId}
        AND BINARY username =
            BINARY ${executiveUsername}
        AND isActive = 1
        AND isApproved = 1
      LIMIT 2
      FOR UPDATE
    `);

  signal?.throwIfAborted();

  if (
    !Array.isArray(administratorResult) ||
    !Array.isArray(administratorResult[0]) ||
    administratorResult[0].length !== 1
  ) {
    throw new Error(
      "EXECUTIVE_AUTHORITY_REQUIRED"
    );
  }

  const administrator =
    administratorResult[0][0];

  if (
    !administrator ||
    typeof administrator !== "object" ||
    Array.isArray(administrator) ||
    parseSkipperDatabaseInteger(
      administrator.id
    ) !== reviewed.adminUserId
  ) {
    throw new Error(
      "EXECUTIVE_AUTHORITY_REQUIRED"
    );
  }

  signal?.throwIfAborted();

  const result = await tx.execute(sql`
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
      resolvedAt,
      UNIX_TIMESTAMP(createdAt) AS createdAfter,
      UNIX_TIMESTAMP(UTC_TIMESTAMP()) AS databaseNow
    FROM skipper_governance_requests
    WHERE requestId = ${reviewed.requestId}
      AND adminUserId = ${reviewed.adminUserId}
    LIMIT 2
    FOR UPDATE
  `);

  signal?.throwIfAborted();

  if (
    !Array.isArray(result) ||
    !Array.isArray(result[0])
  ) {
    throw new Error(
      "INVALID_JOURNAL_READBACK"
    );
  }

  if (result[0].length === 0) {
    throw new Error(
      "GOVERNANCE_REQUEST_NOT_FOUND"
    );
  }

  if (result[0].length !== 1) {
    throw new Error(
      "AMBIGUOUS_GOVERNANCE_REQUEST"
    );
  }

  const row = result[0][0];

  if (
    !row ||
    typeof row !== "object" ||
    Array.isArray(row)
  ) {
    throw new Error(
      "INVALID_JOURNAL_READBACK"
    );
  }

  if (
    row.requestId !== reviewed.requestId ||
    parseSkipperDatabaseInteger(
      row.adminUserId
    ) !== reviewed.adminUserId ||
    row.workflow !== reviewed.workflow ||
    row.action !== reviewed.action ||
    row.expectedAuthorityGeneration !==
      reviewed.expectedAuthorityGeneration ||
    !matchesGovernanceFingerprint(
      expectedFingerprint,
      row.requestFingerprint
    )
  ) {
    throw new Error(
      "GOVERNANCE_REQUEST_MISMATCH"
    );
  }

  if (
    row.status === "committed" ||
    row.status === "rejected"
  ) {
    throw new Error(
      "GOVERNANCE_REQUEST_ALREADY_RESOLVED"
    );
  }

  if (
    row.status !== "pending" ||
    row.auditId !== null ||
    row.resultingAuthorityGeneration !== null ||
    row.rejectionCode !== null ||
    row.resolvedAt !== null
  ) {
    throw new Error(
      "INVALID_JOURNAL_STATE"
    );
  }

  const createdAfter =
    parseSkipperDatabaseInteger(
      row.createdAfter
    );

  const databaseNow =
    parseSkipperDatabaseInteger(
      row.databaseNow
    );

  if (
    !Number.isSafeInteger(createdAfter) ||
    !Number.isSafeInteger(databaseNow) ||
    createdAfter <= 0 ||
    databaseNow <= 0 ||
    createdAfter > databaseNow
  ) {
    throw new Error(
      "INVALID_JOURNAL_TIMESTAMP"
    );
  }

  signal?.throwIfAborted();

  if (reviewed.campaignScope !== undefined) {
    const scope = reviewed.campaignScope;

    const campaignResult = await tx.execute(sql`
      SELECT
        requestId,
        requestFingerprint,
        fingerprintVersion,
        adminUserId,
        audience,
        durationHours,
        repliesEnabled,
        notificationsEnabled,
        specialistConsultationEnabled
      FROM skipper_campaign_scopes
      WHERE requestId = ${reviewed.requestId}
      LIMIT 2
      FOR UPDATE
    `);

    signal?.throwIfAborted();

    if (
      !Array.isArray(campaignResult) ||
      !Array.isArray(campaignResult[0]) ||
      campaignResult[0].length !== 1
    ) {
      throw new Error("CAMPAIGN_SCOPE_UNAVAILABLE");
    }

    const campaign = campaignResult[0][0];

    if (
      !campaign ||
      typeof campaign !== "object" ||
      Array.isArray(campaign) ||
      campaign.requestId !== reviewed.requestId ||
      !matchesGovernanceFingerprint(
        expectedFingerprint,
        campaign.requestFingerprint
      ) ||
      !matchesStoredCampaignPermission(scope, campaign) ||
      parseSkipperDatabaseInteger(
        campaign.adminUserId
      ) !== reviewed.adminUserId ||
      campaign.audience !== scope.audience ||
      parseSkipperDatabaseInteger(
        campaign.durationHours
      ) !== scope.durationHours ||
      parseSkipperDatabaseInteger(
        campaign.repliesEnabled
      ) !== (scope.replies ? 1 : 0) ||
      parseSkipperDatabaseInteger(
        campaign.notificationsEnabled
      ) !== (scope.notify ? 1 : 0)
    ) {
      throw new Error("CAMPAIGN_SCOPE_MISMATCH");
    }
  }

  signal?.throwIfAborted();

  assertConsultationConfigured();
  return Object.freeze({
    requestId: reviewed.requestId,
    adminUserId: reviewed.adminUserId,
    workflow: reviewed.workflow,
    action: reviewed.action,
    requestFingerprint: expectedFingerprint,
    expectedAuthorityGeneration:
      reviewed.expectedAuthorityGeneration,
    status: "pending"
  });
}
