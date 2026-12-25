import "server-only";

import {
  verifyWorkforceToken,
} from "./workforce-auth-token";

import {
  evaluateWorkforcePrincipalBinding,
} from "./workforce-principal-binding";

import {
  evaluateWorkforceAccountEligibility,
} from "./workforce-account-eligibility";

import {
  withWorkforceDatabaseConnection,
} from "./workforce-database-connection";

import {
  withWorkforceVerificationDeadline,
} from "./workforce-database-deadline";

export const WORKFORCE_REQUEST_AUTHORITY_QUERY = `
SELECT
  p.principalId AS principalId,
  p.adminUserId AS adminUserId,
  p.environment AS environment,
  p.status AS status,
  p.revision AS revision,
  a.id AS accountId,
  a.isActive AS isActive,
  a.isApproved AS isApproved
FROM skipper_validation.skipper_workforce_principals AS p
INNER JOIN skipper_validation.skipper_workforce_identity AS a
  ON a.id = p.adminUserId
WHERE p.principalId = ?
  AND p.adminUserId = ?
LIMIT 2
`.trim();

export type WorkforceRequestAuthorityResult =
  | Readonly<{
      authorized: true;
      principalId: string;
      adminUserId: number;
      revision: number;
      scope: "workforce-request";
      operationalAuthority: false;
    }>
  | Readonly<{
      authorized: false;
      reason:
        | "workforce-token-invalid"
        | "workforce-identity-invalid"
        | "workforce-principal-denied"
        | "workforce-account-denied"
        | "workforce-identity-source-unavailable";
    }>;

export interface WorkforceAuthorityQueryPort {
  execute(
    sql: string,
    parameters: [string, number]
  ): Promise<readonly [unknown, unknown]>;
}

type AuthorityDependencies = {
  env: Readonly<
    Record<string, string | undefined>
  >;
  withConnection: <T>(
    run: (
      connection: WorkforceAuthorityQueryPort
    ) => Promise<T>
  ) => Promise<T>;
};

function deny(
  reason: Extract<
    WorkforceRequestAuthorityResult,
    { authorized: false }
  >["reason"]
): WorkforceRequestAuthorityResult {
  return Object.freeze({
    authorized: false,
    reason,
  });
}

/**
 * Request-level authentication only.
 *
 * Principal binding and account eligibility are
 * evaluated from the same database statement.
 *
 * No legacy authentication fallback.
 * No operational execution authority.
 */
export async function resolveWorkforceRequestAuthority(
  token: unknown,
  dependencies: AuthorityDependencies
): Promise<WorkforceRequestAuthorityResult> {
  try {
    const identity = await verifyWorkforceToken(
      token,
      dependencies.env
    );

    if (!identity.verified) {
      return deny("workforce-token-invalid");
    }

    const decision = await dependencies.withConnection(
      async connection => {
        const [rows] =
          await withWorkforceVerificationDeadline(
            () => connection.execute(
              WORKFORCE_REQUEST_AUTHORITY_QUERY,
              [
                identity.principalId,
                identity.adminUserId,
              ]
            )
          );

        if (
          !Array.isArray(rows) ||
          rows.length !== 1 ||
          !rows[0] ||
          typeof rows[0] !== "object" ||
          Array.isArray(rows[0])
        ) {
          return deny("workforce-identity-invalid");
        }

        const row = rows[0] as Record<
          string,
          unknown
        >;

        const expectedKeys = [
          "accountId",
          "adminUserId",
          "environment",
          "isActive",
          "isApproved",
          "principalId",
          "revision",
          "status",
        ].sort();

        const actualKeys = Object.keys(row).sort();

        if (
          actualKeys.length !== expectedKeys.length ||
          actualKeys.some(
            (key, index) =>
              key !== expectedKeys[index]
          )
        ) {
          return deny("workforce-identity-invalid");
        }

        // Reauthenticate immediately after database I/O.
        // An expired or invalidated credential must not
        // reach principal binding.
        const refreshed = await verifyWorkforceToken(
          token,
          dependencies.env
        );

        if (
          !refreshed.verified ||
          refreshed.principalId !== identity.principalId ||
          refreshed.adminUserId !== identity.adminUserId ||
          refreshed.tokenId !== identity.tokenId ||
          refreshed.principalRevision !==
            identity.principalRevision
        ) {
          return deny("workforce-token-invalid");
        }

        const binding =
          evaluateWorkforcePrincipalBinding(
            refreshed,
            [{
              principalId: row.principalId,
              adminUserId: row.adminUserId,
              environment: row.environment,
              status: row.status,
              revision: row.revision,
            }]
          );

        if (!binding.bound) {
          return deny("workforce-principal-denied");
        }

        const eligibility =
          evaluateWorkforceAccountEligibility(
            identity.adminUserId,
            [{
              id: row.accountId,
              isActive: row.isActive,
              isApproved: row.isApproved,
            }]
          );

        if (
          !eligibility.eligible ||
          eligibility.adminUserId !==
            binding.adminUserId
        ) {
          return deny("workforce-account-denied");
        }

        // Reverify after database I/O so a credential
        // expiring during verification cannot succeed.
        const current = await verifyWorkforceToken(
          token,
          dependencies.env
        );

        if (
          !current.verified ||
          current.principalId !== identity.principalId ||
          current.adminUserId !== identity.adminUserId ||
          current.tokenId !== identity.tokenId ||
          current.principalRevision !==
            identity.principalRevision
        ) {
          return deny("workforce-token-invalid");
        }

        return Object.freeze({
          authorized: true,
          principalId: binding.principalId,
          adminUserId: binding.adminUserId,
          revision: binding.revision,
          scope: "workforce-request",
          operationalAuthority: false,
        } as const);
      }
    );

    if (!decision.authorized) {
      return decision;
    }

    // The connection factory has completed cleanup.
    // Reauthenticate before releasing request authority.
    const completed = await verifyWorkforceToken(
      token,
      dependencies.env
    );

    if (
      !completed.verified ||
      completed.principalId !== identity.principalId ||
      completed.adminUserId !== identity.adminUserId ||
      completed.tokenId !== identity.tokenId ||
      completed.principalRevision !==
        identity.principalRevision ||
      completed.principalId !== decision.principalId ||
      completed.adminUserId !== decision.adminUserId ||
      completed.principalRevision !== decision.revision
    ) {
      return deny("workforce-token-invalid");
    }

    return decision;
  } catch {
    return deny(
      "workforce-identity-source-unavailable"
    );
  }
}

export async function readWorkforceRequestAuthority(
  token: unknown
): Promise<WorkforceRequestAuthorityResult> {
  return resolveWorkforceRequestAuthority(
    token,
    {
      env: process.env,
      withConnection: run =>
        withWorkforceDatabaseConnection(
          connection => run(connection)
        ),
    }
  );
}
