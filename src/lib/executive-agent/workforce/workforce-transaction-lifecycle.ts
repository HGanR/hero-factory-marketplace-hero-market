import "server-only";

import type {
  WorkforceTransactionPort,
} from "./workforce-transaction-evidence";

import type {
  WorkforceTransactionOwnership,
} from "./workforce-transaction-handoff";

type LifecycleState =
  | "initial"
  | "beginning"
  | "active"
  | "committing"
  | "rolling-back"
  | "settled"
  | "failed"
  | "closing"
  | "retired";

type DriverLifecycle = Pick<
  WorkforceTransactionPort,
  "beginTransaction" |
  "commit" |
  "rollback" |
  "end"
>;

const claimedDrivers = new WeakSet<object>();
const claimedOwners = new WeakSet<object>();

function unavailable(): Error {
  return new Error(
    "Workforce transaction lifecycle unavailable."
  );
}

/**
 * Internal lifecycle adapter.
 *
 * Requires a trusted driver and its corresponding
 * exclusive ownership capability.
 *
 * Does not authenticate either object, authorize
 * mutations, expose SQL or execute DML.
 *
 * Not connected to a live execution path.
 */
export function createWorkforceTransactionLifecycle(
  driver: DriverLifecycle,
  owner: WorkforceTransactionOwnership
): WorkforceTransactionPort {

  if (
    !driver ||
    typeof driver !== "object" ||
    !owner ||
    typeof owner !== "object" ||
    typeof owner.retire !== "function" ||
    claimedDrivers.has(driver) ||
    claimedOwners.has(owner)
  ) {
    throw unavailable();
  }

  for (const method of [
    "beginTransaction",
    "commit",
    "rollback",
    "end",
  ] as const) {
    if (typeof driver[method] !== "function") {
      throw unavailable();
    }
  }

  claimedDrivers.add(driver);
  claimedOwners.add(owner);

  let state: LifecycleState = "initial";

  function retire(): void {
    if (state === "retired") {
      return;
    }

    state = "retired";

    if (owner.retire() !== true) {
      throw unavailable();
    }
  }

  async function transition(
    expected: LifecycleState,
    pending: LifecycleState,
    completed: LifecycleState,
    operation: () => Promise<void>
  ): Promise<void> {

    if (state !== expected) {
      throw unavailable();
    }

    state = pending;

    try {
      await operation();

      if (state !== pending) {
        throw unavailable();
      }

      state = completed;

    } catch {
      if (state === pending) {
        state = "failed";
      }

      throw unavailable();
    }
  }

  return Object.freeze({

    beginTransaction(): Promise<void> {
      return transition(
        "initial",
        "beginning",
        "active",
        () => driver.beginTransaction()
      );
    },

    commit(): Promise<void> {
      return transition(
        "active",
        "committing",
        "settled",
        () => driver.commit()
      );
    },

    rollback(): Promise<void> {
      return transition(
        "active",
        "rolling-back",
        "settled",
        () => driver.rollback()
      );
    },

    async end(): Promise<void> {
      await transition(
        "settled",
        "closing",
        "closing",
        () => driver.end()
      );

      retire();
    },

    destroy(): void {
      // Use exclusive transport retirement.
      // Never delegate to driver.destroy().
      retire();
    },
  });
}
