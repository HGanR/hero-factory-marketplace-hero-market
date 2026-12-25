import "server-only";

import {
  verifyWorkforceToken,
} from "./workforce-auth-token";

import {
  evaluateWorkforcePrincipalBinding,
  type WorkforcePrincipalBindingResult,
} from "./workforce-principal-binding";

import {
  withWorkforceDatabaseConnection,
} from "./workforce-database-connection";

import {
  withWorkforceVerificationDeadline,
} from "./workforce-database-deadline";

export const WORKFORCE_PRINCIPAL_QUERY = `
SELECT
  principalId,
  adminUserId,
  environment,
  status,
  revision
FROM skipper_workforce_principals
WHERE principalId = ?
LIMIT 2
`.trim();

export interface WorkforcePrincipalQueryPort {
  execute(
    sql: string,
    parameters: [string]
  ): Promise<readonly [unknown, unknown]>;
}

export type WorkforcePrincipalReadResult =
  | WorkforcePrincipalBindingResult
  | Readonly<{
      bound: false;
      reason:
        | "workforce-token-invalid"
        | "principal-source-unavailable";
    }>;

type Environment = Readonly<
  Record<string, string | undefined>
>;

type PrincipalReaderDependencies = {
  env: Environment;
  withConnection: <T>(
    run: (
      connection: WorkforcePrincipalQueryPort
    ) => Promise<T>
  ) => Promise<T>;
};

/**
 * Verifies the original signed token before opening
 * the trusted principal registry.
 *
 * Successful binding is not account eligibility,
 * request authorization or operational authority.
 */
export async function resolveWorkforcePrincipal(
  token: unknown,
  dependencies: PrincipalReaderDependencies
): Promise<WorkforcePrincipalReadResult> {
  const identity = await verifyWorkforceToken(
    token,
    dependencies.env
  );

  if (!identity.verified) {
    return Object.freeze({
      bound: false,
      reason: "workforce-token-invalid",
    });
  }

  try {
    return await dependencies.withConnection(
      async connection => {
        const [rows] =
          await withWorkforceVerificationDeadline(
            () => connection.execute(
              WORKFORCE_PRINCIPAL_QUERY,
              [identity.principalId]
            )
          );

        return evaluateWorkforcePrincipalBinding(
          identity,
          rows
        );
      }
    );
  } catch {
    return Object.freeze({
      bound: false,
      reason: "principal-source-unavailable",
    });
  }
}

export async function readWorkforcePrincipal(
  token: unknown
): Promise<WorkforcePrincipalReadResult> {
  return resolveWorkforcePrincipal(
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
