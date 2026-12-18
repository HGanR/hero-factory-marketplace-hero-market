import "server-only";

import { randomUUID } from "node:crypto";

export function isSkipperAuthorityGeneration(
  value: unknown
): value is string {
  return (
    typeof value === "string" &&
    value.length === 36 &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
  );
}

export function createSkipperAuthorityGeneration(): string {
  const generation = randomUUID();

  if (!isSkipperAuthorityGeneration(generation)) {
    throw new Error("INVALID_AUTHORITY_GENERATION");
  }

  return generation;
}

export function matchesSkipperAuthorityGeneration(
  claimed: unknown,
  current: unknown
): boolean {
  return (
    isSkipperAuthorityGeneration(claimed) &&
    isSkipperAuthorityGeneration(current) &&
    claimed === current
  );
}
