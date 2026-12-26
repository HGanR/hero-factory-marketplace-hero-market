import "server-only";

import {
  createGovernanceFingerprint,
  isGovernanceRequestId,
  matchesGovernanceFingerprint,
  type GovernanceFingerprintInput,
} from "./skipper-governance-fingerprint";

import {
  parseSkipperDatabaseInteger,
} from "./skipper-database-integer";

import {
  isSkipperAuthorityGeneration,
} from "./skipper-authority-generation";

type ReconciliationIdentity = Readonly<{
  requestId: string;
  adminUserId: number;
  requestFingerprint: string;
  workflow: GovernanceFingerprintInput["workflow"];
  action: GovernanceFingerprintInput["action"];
  expectedAuthorityGeneration: string | null;
}>;

export type GovernanceReconciliationEvidence =
  ReconciliationIdentity &
  (
    | Readonly<{
        status: "missing" | "pending";
        terminal: false;
        auditVerified: false;
      }>
    | Readonly<{
        status: "committed";
        terminal: true;
        auditVerified: false;
        auditId: string;
        resultingAuthorityGeneration: string;
        resolvedAfter: number;
      }>
    | Readonly<{
        status: "rejected";
        terminal: true;
        auditVerified: false;
        rejectionCode: "EXECUTIVE_CANCELLED";
        resolvedAfter: number;
      }>
  );

function invalid(): never {
  throw new Error(
    "INVALID_GOVERNANCE_RECONCILIATION_EVIDENCE"
  );
}

function record(
  value: unknown
): Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return invalid();
  }

  return value as Record<string, unknown>;
}

export function validateGovernanceReconciliationEvidence(
  input: GovernanceFingerprintInput,
  rows: unknown,
  signal?: AbortSignal
): GovernanceReconciliationEvidence {
  signal?.throwIfAborted();

  record(input);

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

  const requestFingerprint =
    createGovernanceFingerprint(reviewed);

  const identity: ReconciliationIdentity =
    Object.freeze({
      requestId: reviewed.requestId,
      adminUserId: reviewed.adminUserId,
      requestFingerprint,
      workflow: reviewed.workflow,
      action: reviewed.action,
      expectedAuthorityGeneration:
        reviewed.expectedAuthorityGeneration,
    });

  if (!Array.isArray(rows) || rows.length > 1) {
    return invalid();
  }

  if (rows.length === 0) {
    return Object.freeze({
      ...identity,
      status: "missing",
      terminal: false,
      auditVerified: false,
    });
  }

  const row = record(rows[0]);

  if (
    row.requestId !== identity.requestId ||
    parseSkipperDatabaseInteger(row.adminUserId) !==
      identity.adminUserId ||
    row.workflow !== identity.workflow ||
    row.action !== identity.action ||
    row.expectedAuthorityGeneration !==
      identity.expectedAuthorityGeneration ||
    !matchesGovernanceFingerprint(
      requestFingerprint,
      row.requestFingerprint
    )
  ) {
    return invalid();
  }

  const createdAfter =
    parseSkipperDatabaseInteger(row.createdAfter);

  const databaseNow =
    parseSkipperDatabaseInteger(row.databaseNow);

  if (
    createdAfter === null ||
    databaseNow === null ||
    !Number.isSafeInteger(createdAfter) ||
    !Number.isSafeInteger(databaseNow) ||
    createdAfter <= 0 ||
    databaseNow < createdAfter
  ) {
    return invalid();
  }

  signal?.throwIfAborted();

  if (row.status === "pending") {
    if (
      row.auditId !== null ||
      row.resultingAuthorityGeneration !== null ||
      row.rejectionCode !== null ||
      row.resolvedAfter !== null
    ) {
      return invalid();
    }

    return Object.freeze({
      ...identity,
      status: "pending",
      terminal: false,
      auditVerified: false,
    });
  }

  const resolvedAfter =
    parseSkipperDatabaseInteger(row.resolvedAfter);

  if (
    resolvedAfter === null ||
    !Number.isSafeInteger(resolvedAfter) ||
    resolvedAfter < createdAfter ||
    resolvedAfter > databaseNow
  ) {
    return invalid();
  }

  if (row.status === "committed") {
    const auditId = row.auditId;
    const resultingAuthorityGeneration =
      row.resultingAuthorityGeneration;

    if (
      typeof auditId !== "string" ||
      !isGovernanceRequestId(auditId) ||
      typeof resultingAuthorityGeneration !== "string" ||
      !isSkipperAuthorityGeneration(
        resultingAuthorityGeneration
      ) ||
      resultingAuthorityGeneration ===
        identity.expectedAuthorityGeneration ||
      row.rejectionCode !== null
    ) {
      return invalid();
    }

    signal?.throwIfAborted();

    return Object.freeze({
      ...identity,
      status: "committed",
      terminal: true,
      auditVerified: false,
      auditId,
      resultingAuthorityGeneration,
      resolvedAfter,
    });
  }

  if (row.status === "rejected") {
    const rejectionCode = row.rejectionCode;

    if (
      row.auditId !== null ||
      row.resultingAuthorityGeneration !== null ||
      rejectionCode !== "EXECUTIVE_CANCELLED"
    ) {
      return invalid();
    }

    signal?.throwIfAborted();

    return Object.freeze({
      ...identity,
      status: "rejected",
      terminal: true,
      auditVerified: false,
      rejectionCode,
      resolvedAfter,
    });
  }

  return invalid();
}
