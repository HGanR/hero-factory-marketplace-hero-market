import "server-only";

import {
  planWorkforcePrincipalTransition,
} from "./workforce-principal-lifecycle";

export const WORKFORCE_PRINCIPAL_CAS_QUERY = `
UPDATE skipper_validation.skipper_workforce_principals
SET
  status = ?,
  revision = revision + 1
WHERE
  principalId = ?
  AND adminUserId = ?
  AND environment = ?
  AND status = ?
  AND revision = ?
  AND status <> 'revoked'
  AND revision < 4294967295
  AND (
    revision < 4294967294
    OR ? = 'revoked'
  )
`.trim();

export type WorkforcePrincipalPersistencePlan =
  | Readonly<{
      prepared: true;
      sql: typeof WORKFORCE_PRINCIPAL_CAS_QUERY;
      parameters: readonly [
        string,
        string,
        number,
        string,
        string,
        number,
        string,
      ];
      expectedAffectedRows: 1;
      nextRevision: number;
      nextStatus: "active" | "suspended" | "revoked";
      administrativeAuthorizationRequired: true;
      operationalAuthority: false;
    }>
  | Readonly<{
      prepared: false;
      reason: "principal-transition-denied";
    }>;

/**
 * Prepares an atomic persistence contract only.
 *
 * Does not execute SQL, authenticate an administrator,
 * grant database privileges, or authorize a transition.
 *
 * A separately authorized administrative persistence
 * boundary must execute the exact parameterized update.
 */
export function prepareWorkforcePrincipalPersistence(
  rawRecord: unknown,
  rawRequest: unknown
): WorkforcePrincipalPersistencePlan {
  const transition =
    planWorkforcePrincipalTransition(
      rawRecord,
      rawRequest
    );

  if (!transition.eligible) {
    return {
      prepared: false,
      reason: "principal-transition-denied",
    };
  }

  const { previous, next } = transition;

  const parameters = Object.freeze([
    next.status,
    previous.principalId,
    previous.adminUserId,
    previous.environment,
    previous.status,
    previous.revision,
    next.status,
  ] as const);

  return Object.freeze({
    prepared: true,
    sql: WORKFORCE_PRINCIPAL_CAS_QUERY,
    parameters,
    expectedAffectedRows: 1,
    nextRevision: next.revision,
    nextStatus: next.status,
    administrativeAuthorizationRequired: true,
    operationalAuthority: false,
  });
}

/**
 * Classifies a trusted database update result.
 *
 * Does not establish that a transaction committed.
 * Does not authorize retries or operational execution.
 */
export function classifyPrincipalPersistenceResult(
  affectedRows: unknown
):
  | "single-row-updated"
  | "revision-conflict"
  | "unexpected-write-result" {
  if (affectedRows === 1) {
    return "single-row-updated";
  }

  if (affectedRows === 0) {
    return "revision-conflict";
  }

  return "unexpected-write-result";
}
