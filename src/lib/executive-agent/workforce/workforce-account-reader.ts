import "server-only";

import {
  evaluateWorkforceAccountEligibility,
  isValidWorkforceAccountId,
  type WorkforceAccountEligibility,
} from "./workforce-account-eligibility";

import {
  withWorkforceDatabaseConnection,
} from "./workforce-database-connection";

import {
  withWorkforceVerificationDeadline,
} from "./workforce-database-deadline";

export type WorkforceAccountReadResult =
  | WorkforceAccountEligibility
  | Readonly<{
      eligible: false;
      reason: "identity-source-unavailable";
    }>;

export const WORKFORCE_ACCOUNT_QUERY = `
SELECT id, isActive, isApproved
FROM skipper_workforce_identity
WHERE id = ?
LIMIT 2
`.trim();

export type WorkforceAccountQueryPort = {
  execute(
    sql: string,
    parameters: [number]
  ): Promise<readonly [unknown, unknown]>;
};

/**
 * Internal restricted account lookup.
 *
 * The supplied ID must originate from independently
 * authenticated Executive Administrator credentials.
 *
 * Query failures propagate to the connection factory
 * so that an unusable connection is destroyed.
 */
export async function queryWorkforceAccountEligibility(
  connection: WorkforceAccountQueryPort,
  authenticatedAdminUserId: unknown
): Promise<WorkforceAccountEligibility> {
  if (
    !isValidWorkforceAccountId(
      authenticatedAdminUserId
    )
  ) {
    return {
      eligible: false,
      reason: "invalid-authenticated-identity",
    };
  }

  const [rows] =
    await withWorkforceVerificationDeadline(
      () => connection.execute(
        WORKFORCE_ACCOUNT_QUERY,
        [authenticatedAdminUserId]
      )
    );

  return evaluateWorkforceAccountEligibility(
    authenticatedAdminUserId,
    rows
  );
}

/**
 * Dedicated account eligibility reader.
 *
 * No platform database fallback.
 * No administrator privilege elevation.
 * No operational execution authority.
 */
export async function readWorkforceAccountEligibility(
  authenticatedAdminUserId: unknown
): Promise<WorkforceAccountReadResult> {
  if (
    !isValidWorkforceAccountId(
      authenticatedAdminUserId
    )
  ) {
    return {
      eligible: false,
      reason: "invalid-authenticated-identity",
    };
  }

  try {
    return await withWorkforceDatabaseConnection(
      connection =>
        queryWorkforceAccountEligibility(
          connection,
          authenticatedAdminUserId
        )
    );
  } catch {
    return {
      eligible: false,
      reason: "identity-source-unavailable",
    };
  }
}
