import "server-only";

export type WorkforceHandoffState =
  | "verified"
  | "handed-off"
  | "retired";

export type WorkforceTransactionOwnership =
  Readonly<{
    retire(): boolean;
    operationalAuthority: false;
    mutationAuthorized: false;
  }>;

export type WorkforceHandoff =
  Readonly<{
    getState(): WorkforceHandoffState;

    handoff():
      | WorkforceTransactionOwnership
      | null;

    retire(): boolean;

    operationalAuthority: false;
    mutationAuthorized: false;
  }>;

/**
 * Internal ownership state machine only.
 *
 * The caller must already own a verified connection.
 * This module does not verify that connection,
 * authenticate administrators, authorize SQL,
 * execute transactions or establish rollback.
 *
 * No raw database connection is exposed.
 */
export function createWorkforceTransactionHandoff(
  terminate: () => void
): WorkforceHandoff {
  if (typeof terminate !== "function") {
    throw new Error(
      "Workforce handoff unavailable."
    );
  }

  let state: WorkforceHandoffState =
    "verified";

  function retireFrom(
    expected: WorkforceHandoffState
  ): boolean {
    if (state !== expected) {
      return false;
    }

    // Enter terminal state before invoking cleanup.
    // Recursive calls cannot acquire ownership.
    state = "retired";

    try {
      terminate();
    } catch {
      // Retirement is irreversible.
      // Do not expose transport-specific errors.
      return false;
    }

    return true;
  }

  return Object.freeze({
    getState(): WorkforceHandoffState {
      return state;
    },

    handoff():
      | WorkforceTransactionOwnership
      | null {
      if (state !== "verified") {
        return null;
      }

      // Synchronous, single-use ownership transfer.
      state = "handed-off";

      return Object.freeze({
        retire(): boolean {
          return retireFrom("handed-off");
        },

        operationalAuthority: false as const,
        mutationAuthorized: false as const,
      });
    },

    retire(): boolean {
      return retireFrom("verified");
    },

    operationalAuthority: false as const,
    mutationAuthorized: false as const,
  });
}
