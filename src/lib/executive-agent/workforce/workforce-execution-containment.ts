import {
  hasReservedWorkforceNamespace,
} from "./workforce-identity";

/**
 * Temporary operational containment.
 * Existing authorization requirements remain mandatory.
 * This guard grants no execution authority.
 */
export function assertWorkforceExecutionNotContained(
  agentId: unknown
): void {
  if (
    typeof agentId !== "string" ||
    agentId.trim().length === 0
  ) {
    throw new Error("Invalid agent identity.");
  }

  if (hasReservedWorkforceNamespace(agentId)) {
    throw new Error(
      "Workforce operational activation is unavailable."
    );
  }
}
