import "server-only";

import { sql } from "drizzle-orm";

import {
  createGovernanceFingerprint,
  snapshotGovernanceFingerprintInput,
  campaignPermissionRecord,
  type GovernanceFingerprintInput
} from "./skipper-governance-fingerprint";

import {
  parseSkipperDatabaseInteger
} from "./skipper-database-integer";

type JournalTransaction = {
  execute(query: ReturnType<typeof sql>):
    Promise<unknown>;
};

export type RegisteredGovernanceRequest = Readonly<{
  requestId: string;
  adminUserId: number;
  requestFingerprint: string;
  status: "pending";
}>;

function extractRows(
  result: unknown
): unknown[] {
  if (
    !Array.isArray(result) ||
    !Array.isArray(result[0])
  ) {
    throw new Error("INVALID_JOURNAL_READBACK");
  }

  return result[0];
}

function requireSingleInsertion(
  result: unknown
): void {
  if (
    !Array.isArray(result) ||
    !result[0] ||
    typeof result[0] !== "object" ||
    Array.isArray(result[0]) ||
    parseSkipperDatabaseInteger(
      result[0].affectedRows
    ) !== 1
  ) {
    throw new Error(
      "UNCONFIRMED_REQUEST_REGISTRATION"
    );
  }
}

/**
 * Caller must supply a dedicated transaction.
 *
 * Returned evidence is provisional until the
 * transaction owner confirms successful commit.
 *
 * Duplicate request IDs must propagate as errors.
 * Never use INSERT IGNORE or an upsert here.
 */
export async function insertGovernanceRequest(
  tx: JournalTransaction,
  input: GovernanceFingerprintInput,
  signal?: AbortSignal
): Promise<RegisteredGovernanceRequest> {
  signal?.throwIfAborted();

  const reviewed = snapshotGovernanceFingerprintInput(input);

  const campaignPermission = reviewed.campaignScope === undefined
    ? null : campaignPermissionRecord(reviewed.campaignScope);
  function assertConsultationConfigured() {
    signal?.throwIfAborted();
    if (campaignPermission?.fingerprintVersion === 3 &&
        process.env.SKIPPER_CAMPAIGN_SPECIALIST_GOVERNANCE_ENABLED !== "true") {
      throw new Error("CAMPAIGN_CONSULTATION_PERSISTENCE_NOT_READY");
    }
  }
  assertConsultationConfigured();

  const requestFingerprint =
    createGovernanceFingerprint(reviewed);

  const executiveUsername =
    process.env.ADMIN_USERNAME?.trim();

  if (!executiveUsername) {
    throw new Error(
      "EXECUTIVE_IDENTITY_UNAVAILABLE"
    );
  }

  signal?.throwIfAborted();

  const administrators = extractRows(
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
    `)
  );

  signal?.throwIfAborted();

  const administrator = administrators[0] as
    { id?: unknown } | null | undefined;

  if (
    administrators.length !== 1 ||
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

  assertConsultationConfigured();
  const insertion = await tx.execute(sql`
    INSERT INTO skipper_governance_requests (
      requestId,
      adminUserId,
      workflow,
      action,
      requestFingerprint,
      expectedAuthorityGeneration,
      status,
      createdAt
    ) VALUES (
      ${reviewed.requestId},
      ${reviewed.adminUserId},
      ${reviewed.workflow},
      ${reviewed.action},
      ${requestFingerprint},
      ${reviewed.expectedAuthorityGeneration},
      'pending',
      UTC_TIMESTAMP()
    )
  `);

  requireSingleInsertion(insertion);

  signal?.throwIfAborted();

  if (reviewed.campaignScope !== undefined) {
    const scope = reviewed.campaignScope;
    if (!campaignPermission) throw new Error("INVALID_CAMPAIGN_SCOPE");
    assertConsultationConfigured();

    const campaignInsertion = await tx.execute(sql`
      INSERT INTO skipper_campaign_scopes (
        requestId,
        requestFingerprint,
        fingerprintVersion,
        adminUserId,
        audience,
        durationHours,
        repliesEnabled,
        notificationsEnabled,
        specialistConsultationEnabled,
        createdAt
      ) VALUES (
        ${reviewed.requestId},
        ${requestFingerprint},
        ${campaignPermission.fingerprintVersion},
        ${reviewed.adminUserId},
        ${scope.audience},
        ${scope.durationHours},
        ${scope.replies ? 1 : 0},
        ${scope.notify ? 1 : 0},
        ${campaignPermission.specialistConsultationEnabled},
        UTC_TIMESTAMP()
      )
    `);

    requireSingleInsertion(campaignInsertion);

    signal?.throwIfAborted();
  }

  assertConsultationConfigured();
  return Object.freeze({
    requestId: reviewed.requestId,
    adminUserId: reviewed.adminUserId,
    requestFingerprint,
    status: "pending"
  });
}
