import "server-only";

import { sql } from "drizzle-orm";

import {
  isGovernanceRequestId,
  isGovernanceFingerprint
} from "./skipper-governance-fingerprint";

import {
  isSkipperAuthorityGeneration
} from "./skipper-authority-generation";

import {
  parseSkipperDatabaseInteger
} from "./skipper-database-integer";

import type {
  LockedGovernanceRequest
} from "./skipper-governance-journal-ownership";

type JournalTransaction = {
  execute(query: ReturnType<typeof sql>):
    Promise<unknown>;
};

export type FinalizedGovernanceRequest = Readonly<{
  requestId: string;
  adminUserId: number;
  requestFingerprint: string;
  workflow: LockedGovernanceRequest["workflow"];
  action: LockedGovernanceRequest["action"];
  status: "committed";
  auditId: string;
  resultingAuthorityGeneration: string;
}>;

/**
 * Caller must retain the same transaction used
 * for journal ownership, authority mutation,
 * and executive audit insertion.
 *
 * Returned evidence describes transactional
 * readback. It does not establish that the
 * enclosing transaction has committed.
 */
export async function finalizeGovernanceJournal(
  tx: JournalTransaction,
  ownership: LockedGovernanceRequest,
  auditId: string,
  resultingAuthorityGeneration: string,
  signal?: AbortSignal
): Promise<FinalizedGovernanceRequest> {
  signal?.throwIfAborted();

  if (
    !ownership ||
    typeof ownership !== "object" ||
    Array.isArray(ownership)
  ) {
    throw new Error(
      "INVALID_JOURNAL_OWNERSHIP"
    );
  }

  const reviewed = Object.freeze({
    ...ownership
  });

  if (
    reviewed.status !== "pending" ||
    !isGovernanceRequestId(reviewed.requestId) ||
    !Number.isSafeInteger(reviewed.adminUserId) ||
    reviewed.adminUserId <= 0 ||
    reviewed.adminUserId > 2147483647 ||
    !isGovernanceFingerprint(
      reviewed.requestFingerprint
    ) ||
    ![
      "registration_outreach",
      "incoming_reply"
    ].includes(reviewed.workflow) ||
    ![
      "grant",
      "suspend",
      "resume",
      "revoke"
    ].includes(reviewed.action) ||
    (
      reviewed.expectedAuthorityGeneration !== null &&
      !isSkipperAuthorityGeneration(
        reviewed.expectedAuthorityGeneration
      )
    ) ||
    (
      reviewed.action !== "grant" &&
      reviewed.expectedAuthorityGeneration === null
    )
  ) {
    throw new Error(
      "INVALID_JOURNAL_OWNERSHIP"
    );
  }

  if (!isGovernanceRequestId(auditId)) {
    throw new Error(
      "INVALID_JOURNAL_AUDIT_ID"
    );
  }

  if (
    !isSkipperAuthorityGeneration(
      resultingAuthorityGeneration
    ) ||
    resultingAuthorityGeneration ===
      reviewed.expectedAuthorityGeneration
  ) {
    throw new Error(
      "INVALID_RESULTING_AUTHORITY_GENERATION"
    );
  }

  signal?.throwIfAborted();

  const mutation = await tx.execute(sql`
    UPDATE skipper_governance_requests
    SET
      status = 'committed',
      auditId = ${auditId},
      resultingAuthorityGeneration =
        ${resultingAuthorityGeneration},
      resolvedAt = UTC_TIMESTAMP()
    WHERE requestId = ${reviewed.requestId}
      AND adminUserId = ${reviewed.adminUserId}
      AND workflow = ${reviewed.workflow}
      AND action = ${reviewed.action}
      AND requestFingerprint =
        ${reviewed.requestFingerprint}
      AND expectedAuthorityGeneration <=>
        ${reviewed.expectedAuthorityGeneration}
      AND status = 'pending'
      AND auditId IS NULL
      AND resultingAuthorityGeneration IS NULL
      AND rejectionCode IS NULL
      AND resolvedAt IS NULL
      AND createdAt <= UTC_TIMESTAMP()
  `);

  signal?.throwIfAborted();

  if (
    !Array.isArray(mutation) ||
    !mutation[0] ||
    typeof mutation[0] !== "object" ||
    Array.isArray(mutation[0]) ||
    parseSkipperDatabaseInteger(
      mutation[0].affectedRows
    ) !== 1
  ) {
    throw new Error(
      "UNCONFIRMED_JOURNAL_FINALIZATION"
    );
  }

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
      UNIX_TIMESTAMP(createdAt) AS createdAfter,
      UNIX_TIMESTAMP(resolvedAt) AS resolvedAfter,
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
    !Array.isArray(result[0]) ||
    result[0].length !== 1
  ) {
    throw new Error(
      "INVALID_FINALIZED_JOURNAL_READBACK"
    );
  }

  const row = result[0][0];

  if (
    !row ||
    typeof row !== "object" ||
    Array.isArray(row) ||
    row.requestId !== reviewed.requestId ||
    parseSkipperDatabaseInteger(
      row.adminUserId
    ) !== reviewed.adminUserId ||
    row.workflow !== reviewed.workflow ||
    row.action !== reviewed.action ||
    row.requestFingerprint !==
      reviewed.requestFingerprint ||
    row.expectedAuthorityGeneration !==
      reviewed.expectedAuthorityGeneration ||
    row.status !== "committed" ||
    row.auditId !== auditId ||
    row.resultingAuthorityGeneration !==
      resultingAuthorityGeneration ||
    row.rejectionCode !== null
  ) {
    throw new Error(
      "INVALID_FINALIZED_JOURNAL_READBACK"
    );
  }

  const createdAfter =
    parseSkipperDatabaseInteger(
      row.createdAfter
    );

  const resolvedAfter =
    parseSkipperDatabaseInteger(
      row.resolvedAfter
    );

  const databaseNow =
    parseSkipperDatabaseInteger(
      row.databaseNow
    );

  if (
    !Number.isSafeInteger(createdAfter) ||
    !Number.isSafeInteger(resolvedAfter) ||
    !Number.isSafeInteger(databaseNow) ||
    createdAfter <= 0 ||
    resolvedAfter < createdAfter ||
    databaseNow < resolvedAfter
  ) {
    throw new Error(
      "INVALID_FINALIZED_JOURNAL_TIMESTAMP"
    );
  }

  signal?.throwIfAborted();

  return Object.freeze({
    requestId: reviewed.requestId,
    adminUserId: reviewed.adminUserId,
    requestFingerprint:
      reviewed.requestFingerprint,
    workflow: reviewed.workflow,
    action: reviewed.action,
    status: "committed",
    auditId,
    resultingAuthorityGeneration
  });
}
