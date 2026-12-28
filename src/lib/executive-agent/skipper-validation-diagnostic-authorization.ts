import "server-only";

import { timingSafeEqual } from "node:crypto";

type Environment = Readonly<
  Record<string, string | undefined>
>;

export function authorizeValidationDiagnostic(
  env: Environment,
  authorization: string | null
): boolean {
  if (
    env.VERCEL_ENV !== "preview" ||
    env.SKIPPER_CAMPAIGN_VALIDATION_MODE !== "true" ||
    env.SKIPPER_VALIDATION_DIAGNOSTICS_ENABLED !== "true"
  ) {
    return false;
  }

  const secret =
    env.SKIPPER_VALIDATION_DIAGNOSTIC_SECRET;

  if (
    typeof secret !== "string" ||
    secret.length !== 64 ||
    /[^a-f0-9]/.test(secret)
  ) {
    return false;
  }

  if (
    typeof authorization !== "string" ||
    authorization.length !== 71 ||
    !authorization.startsWith("Bearer ")
  ) {
    return false;
  }

  const supplied = authorization.slice(7);

  if (/[^a-f0-9]/.test(supplied)) {
    return false;
  }

  const expected = Buffer.from(secret, "ascii");
  const provided = Buffer.from(supplied, "ascii");

  return (
    expected.length === provided.length &&
    timingSafeEqual(expected, provided)
  );
}
