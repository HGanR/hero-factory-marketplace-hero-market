import { randomUUID } from "node:crypto";

import {
  hasReservedWorkforceNamespace,
  isWorkforceAgentId,
} from "./workforce-identity";

/**
 * Governed creation accepts only canonical reserved identities.
 * This validation does not grant creation or execution authority.
 */
export function assertGovernedCreationIdentity(
  value: unknown
): asserts value is string {
  if (
    !isWorkforceAgentId(value) ||
    value !== value.toLowerCase()
  ) {
    throw new Error(
      "Invalid governed workforce creation identity."
    );
  }
}

/**
 * Ordinary creation paths cannot allocate reserved identities.
 */
export function assertOrdinaryCreationIdentity(
  value: unknown
): asserts value is string {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value !== value.trim() ||
    hasReservedWorkforceNamespace(value)
  ) {
    throw new Error(
      "Invalid ordinary agent creation identity."
    );
  }
}

/**
 * Allocate a UUID outside the governed workforce namespace.
 * Bounded retries prevent indefinite allocation attempts.
 */
export function createOrdinaryAgentId(): string {
  for (let attempt = 0; attempt < 8; attempt++) {
    const id = randomUUID();

    if (!hasReservedWorkforceNamespace(id)) {
      assertOrdinaryCreationIdentity(id);
      return id;
    }
  }

  throw new Error(
    "Unable to allocate ordinary agent identity."
  );
}
