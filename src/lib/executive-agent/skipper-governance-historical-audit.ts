import "server-only";

import {
  createGovernanceFingerprint,
  matchesGovernanceFingerprint,
  type GovernanceFingerprintInput,
} from "./skipper-governance-fingerprint";

import {
  parseSkipperDatabaseInteger,
} from "./skipper-database-integer";

import {
  isSkipperAuthorityGeneration,
} from "./skipper-authority-generation";

import {
  validateGovernanceReconciliationEvidence,
  type GovernanceReconciliationEvidence,
} from "./skipper-governance-reconciliation-evidence";

type CommittedEvidence = Extract<
  GovernanceReconciliationEvidence,
  { status: "committed" }
>;

export type VerifiedHistoricalGovernanceAudit =
  Readonly<
    Omit<CommittedEvidence, "auditVerified"> & {
      auditVerified: true;
      auditCreatedAfter: number;
    }
  >;

function invalid(): never {
  throw new Error(
    "INVALID_HISTORICAL_GOVERNANCE_AUDIT"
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

function parseJsonRecord(
  value: unknown
): Record<string, unknown> {
  if (
    typeof value !== "string" ||
    Buffer.byteLength(value, "utf8") > 16384
  ) {
    return invalid();
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(value);
  } catch {
    return invalid();
  }

  return record(parsed);
}

function integer(value: unknown): number {
  const parsed = parseSkipperDatabaseInteger(value);

  if (
    !Number.isSafeInteger(parsed) ||
    parsed <= 0
  ) {
    return invalid();
  }

  return parsed;
}

function nullableTimestamp(
  value: unknown,
  start: number,
  end: number
): number | null {
  if (value === null) return null;

  const parsed = integer(value);

  if (parsed < start || parsed > end) {
    return invalid();
  }

  return parsed;
}

function authorization(
  value: unknown,
  latestTimestamp: number
) {
  const row = record(value);

  const authorizedBy = integer(row.authorizedBy);
  const authorizedAfter = integer(row.authorizedAfter);
  const expiresAfter = integer(row.expiresAfter);

  const authorityGeneration = row.authorityGeneration;

  if (
    authorizedBy > 2147483647 ||
    authorizedAfter > latestTimestamp ||
    expiresAfter <= authorizedAfter ||
    typeof authorityGeneration !== "string" ||
    !isSkipperAuthorityGeneration(authorityGeneration)
  ) {
    return invalid();
  }

  return Object.freeze({
    authorizedBy,
    authorizedAfter,
    expiresAfter,
    authorityGeneration,
    suspendedAfter: nullableTimestamp(
      row.suspendedAfter,
      authorizedAfter,
      latestTimestamp
    ),
    revokedAfter: nullableTimestamp(
      row.revokedAfter,
      authorizedAfter,
      latestTimestamp
    ),
  });
}

/**
 * Corroborates historical governance evidence.
 *
 * Does not query or modify storage.
 * Does not establish current standing authority.
 * Does not authorize retries or execution.
 *
 * The authenticated service must obtain both
 * record sets from trusted database storage.
 */
export function verifyHistoricalGovernanceAudit(
  input: GovernanceFingerprintInput,
  journalRows: unknown,
  auditRows: unknown,
  signal?: AbortSignal
): VerifiedHistoricalGovernanceAudit {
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

  const fingerprint =
    createGovernanceFingerprint(reviewed);

  const evidence =
    validateGovernanceReconciliationEvidence(
      reviewed,
      journalRows,
      signal
    );

  if (evidence.status !== "committed") {
    return invalid();
  }

  if (
    !Array.isArray(journalRows) ||
    journalRows.length !== 1 ||
    !Array.isArray(auditRows) ||
    auditRows.length !== 1
  ) {
    return invalid();
  }

  const journal = record(journalRows[0]);
  const audit = record(auditRows[0]);

  const journalCreatedAfter =
    integer(journal.createdAfter);

  const auditCreatedAfter =
    integer(audit.createdAfter);

  if (
    audit.id !== evidence.auditId ||
    integer(audit.adminUserId) !== reviewed.adminUserId ||
    audit.prompt !== null ||
    audit.toolName !== "skipper.autonomous.governance" ||
    audit.actionType !==
      "skipper_authority_" + reviewed.action ||
    audit.targetType !==
      "skipper_standing_authorization" ||
    audit.targetId !== reviewed.workflow ||
    audit.approvalStatus !== "executed" ||
    auditCreatedAfter < journalCreatedAfter ||
    auditCreatedAfter > evidence.resolvedAfter
  ) {
    return invalid();
  }

  signal?.throwIfAborted();

  const decision = parseJsonRecord(audit.inputJson);
  const outcome = parseJsonRecord(audit.outputJson);

  if (
    decision.requestId !== reviewed.requestId ||
    !matchesGovernanceFingerprint(
      fingerprint,
      decision.requestFingerprint
    ) ||
    decision.workflow !== reviewed.workflow ||
    decision.action !== reviewed.action ||
    decision.humanConfirmed !== true ||
    decision.rationale !== reviewed.rationale.trim() ||
    decision.expectedAuthorityGeneration !==
      reviewed.expectedAuthorityGeneration ||
    decision.durationHours !==
      (reviewed.durationHours ?? null)
  ) {
    return invalid();
  }

  if (reviewed.campaignScope !== undefined) {
    const scope = record(decision.campaignScope);

    if (
      decision.authorityKind !== "campaign" ||
      decision.campaignRequestId !== reviewed.requestId ||
      scope.audience !== reviewed.campaignScope.audience ||
      scope.durationHours !== reviewed.campaignScope.durationHours ||
      scope.replies !== reviewed.campaignScope.replies ||
      scope.notify !== reviewed.campaignScope.notify ||
      Object.keys(scope).length !== 4
    ) {
      return invalid();
    }
  } else {
    if (decision.campaignScope !== undefined) {
      return invalid();
    }

    if (decision.authorityKind === "campaign") {
      if (
        reviewed.action === "grant" ||
        reviewed.workflow !== "registration_outreach" ||
        typeof decision.campaignRequestId !== "string" ||
        !isSkipperAuthorityGeneration(
          decision.campaignRequestId
        ) ||
        decision.campaignRequestId === reviewed.requestId ||
        decision.campaignRequestId ===
          reviewed.expectedAuthorityGeneration ||
        decision.campaignRequestId ===
          evidence.resultingAuthorityGeneration
      ) {
        return invalid();
      }
    } else if (
      (
        decision.authorityKind !== undefined &&
        decision.authorityKind !== "legacy"
      ) ||
      decision.campaignRequestId !== undefined
    ) {
      return invalid();
    }
  }

  const current = authorization(
    outcome.current,
    auditCreatedAfter
  );

  if (
    current.authorityGeneration !==
      evidence.resultingAuthorityGeneration ||
    current.authorityGeneration ===
      reviewed.expectedAuthorityGeneration
  ) {
    return invalid();
  }

  const previous = outcome.previous === null
    ? null
    : authorization(
        outcome.previous,
        auditCreatedAfter
      );

  if (
    (previous?.authorityGeneration ?? null) !==
      reviewed.expectedAuthorityGeneration
  ) {
    return invalid();
  }

  if (reviewed.action === "grant") {
    if (
      current.authorizedBy !== reviewed.adminUserId ||
      current.suspendedAfter !== null ||
      current.revokedAfter !== null ||
      current.authorizedAfter < journalCreatedAfter ||
      current.expiresAfter - current.authorizedAfter !==
        Number(reviewed.durationHours) * 3600
    ) {
      return invalid();
    }

    if (
      previous &&
      previous.revokedAfter === null &&
      previous.expiresAfter > current.authorizedAfter
    ) {
      return invalid();
    }
  } else {
    if (
      !previous ||
      previous.revokedAfter !== null ||
      current.authorizedBy !== previous.authorizedBy ||
      current.authorizedAfter !== previous.authorizedAfter ||
      current.expiresAfter !== previous.expiresAfter
    ) {
      return invalid();
    }

    if (
      reviewed.action === "suspend" ||
      reviewed.action === "resume"
    ) {
      if (
        previous.authorizedBy !== reviewed.adminUserId ||
        current.revokedAfter !== null ||
        previous.expiresAfter <= journalCreatedAfter
      ) {
        return invalid();
      }
    }

    if (reviewed.action === "suspend") {
      if (
        previous.suspendedAfter !== null ||
        current.suspendedAfter === null ||
        current.suspendedAfter < journalCreatedAfter ||
        current.suspendedAfter >= current.expiresAfter
      ) {
        return invalid();
      }
    }

    if (reviewed.action === "resume") {
      if (
        previous.suspendedAfter === null ||
        current.suspendedAfter !== null
      ) {
        return invalid();
      }
    }

    if (reviewed.action === "revoke") {
      if (
        current.revokedAfter === null ||
        current.revokedAfter < journalCreatedAfter ||
        current.suspendedAfter !== previous.suspendedAfter
      ) {
        return invalid();
      }
    }
  }

  // Classification is historical evidence only.
  // Persistent generation bindings require independent
  // verification by the authenticated reconciliation service.

  signal?.throwIfAborted();

  return Object.freeze({
    ...evidence,
    auditVerified: true as const,
    auditCreatedAfter,
  });
}
