import { randomUUID } from "node:crypto";

/**
 * Reserved identity namespace for governed workforce agents.
 * Collision checks and creation-path enforcement are required
 * before operational activation.
 */
export const WORKFORCE_ID_PREFIX = "5a1f2026-";

const WORKFORCE_ID_PATTERN =
  /^5a1f2026-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function hasReservedWorkforceNamespace(
  value: unknown
): boolean {
  return (
    typeof value === "string" &&
    value.trim().toLowerCase()
      .startsWith(WORKFORCE_ID_PREFIX)
  );
}

export function isWorkforceAgentId(
  value: unknown
): value is string {
  return (
    typeof value === "string" &&
    WORKFORCE_ID_PATTERN.test(value)
  );
}

export function createWorkforceAgentId(): string {
  const id =
    WORKFORCE_ID_PREFIX + randomUUID().slice(9);

  if (!isWorkforceAgentId(id)) {
    throw new Error(
      "Invalid workforce identity generated."
    );
  }

  return id;
}
