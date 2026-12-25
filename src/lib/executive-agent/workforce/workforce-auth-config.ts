export const WORKFORCE_AUTH_ISSUER =
  "urn:troothhurtz:skipper:workforce:validation";

export const WORKFORCE_AUTH_AUDIENCE =
  "urn:troothhurtz:skipper:workforce:request";

export const WORKFORCE_AUTH_ENVIRONMENT =
  "skipper_validation";

export const WORKFORCE_AUTH_MAX_TOKEN_AGE_SECONDS =
  300;

export const WORKFORCE_AUTH_ALGORITHM =
  "HS256" as const;

export type WorkforceAuthConfig = Readonly<{
  signingKey: Uint8Array;
  issuer: typeof WORKFORCE_AUTH_ISSUER;
  audience: typeof WORKFORCE_AUTH_AUDIENCE;
  environment: typeof WORKFORCE_AUTH_ENVIRONMENT;
  algorithm: typeof WORKFORCE_AUTH_ALGORITHM;
  maxTokenAgeSeconds:
    typeof WORKFORCE_AUTH_MAX_TOKEN_AGE_SECONDS;
}>;

function unavailable(): never {
  throw new Error(
    "Workforce authentication configuration unavailable."
  );
}

export function resolveWorkforceAuthConfig(
  env: Readonly<Record<string, string | undefined>>
): WorkforceAuthConfig {
  if (
    env.VERCEL_ENV !== "development" &&
    env.VERCEL_ENV !== "preview"
  ) {
    return unavailable();
  }

  const secret =
    env.SKIPPER_WORKFORCE_JWT_SECRET;

  if (
    typeof secret !== "string" ||
    !/^[a-f0-9]{64}$/.test(secret)
  ) {
    return unavailable();
  }

  // Reject obvious placeholder or repeated-byte keys.
  if (
    new Set(secret.match(/.{2}/g)).size < 16
  ) {
    return unavailable();
  }

  const platformSecret =
    env.JWT_SECRET?.trim();

  if (
    platformSecret &&
    platformSecret.toLowerCase() === secret
  ) {
    return unavailable();
  }

  const signingKey = Uint8Array.from(
    secret.match(/.{2}/g)!,
    byte => Number.parseInt(byte, 16)
  );

  if (signingKey.byteLength !== 32) {
    return unavailable();
  }

  return Object.freeze({
    signingKey,
    issuer: WORKFORCE_AUTH_ISSUER,
    audience: WORKFORCE_AUTH_AUDIENCE,
    environment: WORKFORCE_AUTH_ENVIRONMENT,
    algorithm: WORKFORCE_AUTH_ALGORITHM,
    maxTokenAgeSeconds:
      WORKFORCE_AUTH_MAX_TOKEN_AGE_SECONDS,
  });
}
