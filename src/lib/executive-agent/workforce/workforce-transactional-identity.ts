import "server-only";

import {
  verifyWorkforceToken,
  type WorkforceTokenResult,
} from "./workforce-auth-token";

import {
  evaluateWorkforcePrincipalBinding,
} from "./workforce-principal-binding";

import {
  evaluateWorkforceAccountEligibility,
} from "./workforce-account-eligibility";

import {
  withWorkforceVerificationDeadline,
} from "./workforce-database-deadline";

type Environment = Readonly<
  Record<string, string | undefined>
>;

type VerifiedIdentity = Extract<
  WorkforceTokenResult,
  { verified: true }
>;

export interface WorkforceIdentityLockPort {
  execute(
    sql: string,
    parameters: readonly (string | number)[]
  ): Promise<readonly [unknown, unknown]>;
}

export const WORKFORCE_PRINCIPAL_LOCK_SQL = `
SELECT
  principalId,
  adminUserId,
  environment,
  status,
  revision
FROM skipper_validation.skipper_workforce_principals
WHERE principalId = ?
  AND adminUserId = ?
LIMIT 2
FOR UPDATE NOWAIT
`.trim();

export const WORKFORCE_ACCOUNT_LOCK_SQL = `
SELECT
  id,
  isActive,
  isApproved
FROM skipper_validation.skipper_workforce_identity
WHERE id = ?
LIMIT 2
FOR UPDATE NOWAIT
`.trim();

function denied(): Error {
  return new Error(
    "Workforce transactional identity denied."
  );
}

function sameIdentity(
  original: VerifiedIdentity,
  current: WorkforceTokenResult
): current is VerifiedIdentity {
  return (
    current.verified &&
    current.principalId === original.principalId &&
    current.adminUserId === original.adminUserId &&
    current.principalRevision ===
      original.principalRevision &&
    current.tokenId === original.tokenId &&
    current.issuedAt === original.issuedAt &&
    current.expiresAt === original.expiresAt
  );
}

function extractRows(result: unknown): unknown {
  if (
    !Array.isArray(result) ||
    result.length !== 2 ||
    !Array.isArray(result[0])
  ) {
    throw denied();
  }

  return result[0];
}

/**
 * Internal transactional identity foundation.
 *
 * Requires a trusted, exclusively owned connection
 * with an already active pessimistic transaction.
 *
 * This module does not establish transaction ownership,
 * verify database identity, authorize mutations,
 * commit transactions, or issue credentials.
 *
 * Not connected to a live execution endpoint.
 */
export async function revalidateWorkforceTransactionalIdentity(
  port: WorkforceIdentityLockPort,
  token: unknown,
  expectedAdminUserId: number,
  env: Environment
) {
  const initial = await verifyWorkforceToken(
    token,
    env
  );

  if (
    !initial.verified ||
    initial.adminUserId !== expectedAdminUserId
  ) {
    throw denied();
  }

  const principalResult =
    await withWorkforceVerificationDeadline(
      () => port.execute(
        WORKFORCE_PRINCIPAL_LOCK_SQL,
        [
          initial.principalId,
          initial.adminUserId,
        ]
      )
    );

  const refreshed = await verifyWorkforceToken(
    token,
    env
  );

  if (!sameIdentity(initial, refreshed)) {
    throw denied();
  }

  const principal =
    evaluateWorkforcePrincipalBinding(
      refreshed,
      extractRows(principalResult)
    );

  if (!principal.bound) {
    throw denied();
  }

  const accountResult =
    await withWorkforceVerificationDeadline(
      () => port.execute(
        WORKFORCE_ACCOUNT_LOCK_SQL,
        [initial.adminUserId]
      )
    );

  const current = await verifyWorkforceToken(
    token,
    env
  );

  if (!sameIdentity(initial, current)) {
    throw denied();
  }

  const eligibility =
    evaluateWorkforceAccountEligibility(
      current.adminUserId,
      extractRows(accountResult)
    );

  if (
    !eligibility.eligible ||
    eligibility.adminUserId !== principal.adminUserId
  ) {
    throw denied();
  }

  return Object.freeze({
    principalId: current.principalId,
    adminUserId: current.adminUserId,
    principalRevision: current.principalRevision,
    tokenId: current.tokenId,
    issuedAt: current.issuedAt,
    expiresAt: current.expiresAt,
    principalValidated: true as const,
    accountValidated: true as const,
    mutationAuthorized: false as const,
    operationalAuthority: false as const,
    credentialIssuanceAuthorized: false as const,
  });
}
