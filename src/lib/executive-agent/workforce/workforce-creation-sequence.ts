import "server-only";

import {
  prepareWorkforceApprovalStatements,
} from "./workforce-approval-statements";

import {
  prepareWorkforceCreationStatements,
} from "./workforce-creation-statements";

import {
  collectWorkforceTransactionEvidence,
  type WorkforceTransactionPort,
} from "./workforce-transaction-evidence";

import {
  withWorkforceVerificationDeadline,
  WorkforceVerificationTimeoutError,
} from "./workforce-database-deadline";

export interface WorkforceCreationExecutionPort
  extends WorkforceTransactionPort {

  execute(
    sql: string,
    parameters: readonly (string | number)[]
  ): Promise<readonly [unknown, unknown]>;
}

const claimedPorts = new WeakSet<object>();

function unavailable(): Error {
  return new Error(
    "Workforce creation sequence unavailable."
  );
}

function requireSingleAffectedRow(
  result: unknown
): void {

  if (
    !Array.isArray(result) ||
    result.length !== 2 ||
    !result[0] ||
    typeof result[0] !== "object" ||
    Array.isArray(result[0]) ||
    !Object.hasOwn(result[0], "affectedRows") ||
    result[0].affectedRows !== 1
  ) {
    throw unavailable();
  }
}

/**
 * Internal simulated execution foundation.
 *
 * The supplied port must represent one exclusive
 * transaction and its corresponding SQL executor.
 *
 * This function does not authenticate administrators,
 * verify persisted approvals or grant mutation authority.
 *
 * Do not connect to a live database or operational
 * endpoint until those independent boundaries exist.
 */
export async function collectWorkforceCreationEvidence(
  port: WorkforceCreationExecutionPort,
  rawContext: unknown,
  rawPayload: unknown,
  statementTimeoutMs = 5000
) {

  // Validate and snapshot all parameters before
  // beginning any asynchronous database operation.
  const plan = prepareWorkforceCreationStatements(
    rawContext,
    rawPayload
  );

  return collectPreparedCreationEvidence(
    port,
    plan,
    statementTimeoutMs
  );
}

/**
 * Simulated unified approval and creation execution.
 *
 * Derives the agent exclusively from the reviewed
 * approval. Does not authenticate the administrator,
 * establish principal eligibility, or authorize
 * live database mutations.
 */
export async function collectWorkforceApprovedCreationEvidence(
  port: WorkforceCreationExecutionPort,
  rawContext: unknown,
  rawApproval: unknown,
  statementTimeoutMs = 5000
) {
  const plan = prepareWorkforceApprovalStatements(
    rawContext,
    rawApproval
  );

  return collectPreparedCreationEvidence(
    port,
    plan,
    statementTimeoutMs
  );
}

type PreparedCreationPlan =
  | ReturnType<typeof prepareWorkforceCreationStatements>
  | ReturnType<typeof prepareWorkforceApprovalStatements>;

/**
 * Private execution mechanism shared by the two
 * fixed statement preparation contracts.
 *
 * Never accepts caller-supplied SQL or arbitrary plans.
 */
async function collectPreparedCreationEvidence(
  port: WorkforceCreationExecutionPort,
  plan: PreparedCreationPlan,
  statementTimeoutMs: number
) {
  if (
    !port ||
    typeof port !== "object" ||
    claimedPorts.has(port)
  ) {
    throw unavailable();
  }

  for (const method of [
    "beginTransaction",
    "commit",
    "rollback",
    "end",
    "destroy",
    "execute",
  ] as const) {
    if (typeof port[method] !== "function") {
      throw unavailable();
    }
  }

  if (
    !Number.isSafeInteger(statementTimeoutMs) ||
    statementTimeoutMs < 1 ||
    statementTimeoutMs > 5000
  ) {
    throw unavailable();
  }

  claimedPorts.add(port);

  let cancelled = false;

  function assertExecutionAvailable(): void {
    if (cancelled) {
      throw unavailable();
    }
  }

  const lifecycle: WorkforceTransactionPort =
    Object.freeze({

      async beginTransaction() {
        assertExecutionAvailable();
        await port.beginTransaction();
        assertExecutionAvailable();
      },

      async commit() {
        assertExecutionAvailable();
        await port.commit();
        assertExecutionAvailable();
      },

      async rollback() {
        cancelled = true;
        await port.rollback();
      },

      async end() {
        cancelled = true;
        await port.end();
      },

      destroy() {
        cancelled = true;
        port.destroy();
      },
    });

  const outcome =
    await collectWorkforceTransactionEvidence(
      lifecycle,
      async () => {

        for (const statement of plan.statements) {

          assertExecutionAvailable();

          try {
            const result =
              await withWorkforceVerificationDeadline(
                () => {
                  assertExecutionAvailable();

                  return port.execute(
                    statement.sql,
                    statement.parameters
                  );
                },
                statementTimeoutMs
              );

            assertExecutionAvailable();

            requireSingleAffectedRow(result);

          } catch (error) {
            if (
              error instanceof
              WorkforceVerificationTimeoutError
            ) {
              cancelled = true;
            }

            throw error;
          }
        }

        // One completed logical creation operation.
        // Every SQL result was independently required
        // to report exactly one affected row.
        assertExecutionAvailable();

        return 1;
      }
    );

  cancelled = true;

  return Object.freeze({
    agentId: plan.agentId,
    approvalId: plan.approvalId,
    outcome,
    operationalAuthority: false as const,
    credentialIssuanceAuthorized: false as const,
    activationRequiresSeparateApproval: true as const,
  });
}
