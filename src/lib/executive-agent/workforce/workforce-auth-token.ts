import "server-only";

import { jwtVerify } from "jose";

import {
  resolveWorkforceAuthConfig,
} from "./workforce-auth-config";

import {
  isValidWorkforceAccountId,
} from "./workforce-account-eligibility";

export const WORKFORCE_TOKEN_TYPE =
  "skipper-workforce+jwt";

export type WorkforceTokenResult =
  | Readonly<{
      verified: true;
      principalId: string;
      adminUserId: number;
      principalRevision: number;
      tokenId: string;
      issuedAt: number;
      expiresAt: number;
      operationalAuthority: false;
    }>
  | Readonly<{
      verified: false;
      reason: "workforce-token-invalid";
    }>;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function denied(): WorkforceTokenResult {
  return Object.freeze({
    verified: false,
    reason: "workforce-token-invalid",
  });
}

export async function verifyWorkforceToken(
  token: unknown,
  env: Readonly<Record<string, string | undefined>>
): Promise<WorkforceTokenResult> {
  if (
    typeof token !== "string" ||
    token.length < 1 ||
    token.length > 4096 ||
    !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)
  ) {
    return denied();
  }

  try {
    const config =
      resolveWorkforceAuthConfig(env);

    const { payload, protectedHeader } =
      await jwtVerify(
        token,
        config.signingKey,
        {
          algorithms: [config.algorithm],
          issuer: config.issuer,
          audience: config.audience,
          typ: WORKFORCE_TOKEN_TYPE,
          requiredClaims: [
            "iss",
            "aud",
            "sub",
            "iat",
            "exp",
            "jti",
            "principalRevision",
          ],
          maxTokenAge:
            config.maxTokenAgeSeconds,
          clockTolerance: 0,
        }
      );

    if (
      protectedHeader.typ !== WORKFORCE_TOKEN_TYPE ||
      Object.keys(protectedHeader).some(
        key => key !== "alg" && key !== "typ"
      )
    ) {
      return denied();
    }

    const expectedClaims = [
      "adminUserId",
      "aud",
      "environment",
      "exp",
      "iat",
      "iss",
      "jti",
      "principalRevision",
      "scope",
      "sub",
    ].sort();

    const actualClaims =
      Object.keys(payload).sort();

    if (
      actualClaims.length !== expectedClaims.length ||
      actualClaims.some(
        (key, index) => key !== expectedClaims[index]
      )
    ) {
      return denied();
    }

    if (
      payload.iss !== config.issuer ||
      payload.aud !== config.audience ||
      payload.environment !== config.environment ||
      payload.scope !== "workforce-request" ||
      !isValidWorkforceAccountId(payload.adminUserId) ||
      typeof payload.principalRevision !== "number" ||
      !Number.isSafeInteger(payload.principalRevision) ||
      payload.principalRevision < 1 ||
      payload.principalRevision > 4294967295 ||
      typeof payload.sub !== "string" ||
      !UUID_PATTERN.test(payload.sub) ||
      typeof payload.jti !== "string" ||
      !UUID_PATTERN.test(payload.jti) ||
      payload.sub === payload.jti ||
      typeof payload.iat !== "number" ||
      typeof payload.exp !== "number" ||
      !Number.isSafeInteger(payload.iat) ||
      !Number.isSafeInteger(payload.exp)
    ) {
      return denied();
    }

    const now = Math.floor(Date.now() / 1000);

    if (
      payload.iat <= 0 ||
      payload.iat > now ||
      payload.exp <= now ||
      payload.exp <= payload.iat ||
      payload.exp - payload.iat >
        config.maxTokenAgeSeconds
    ) {
      return denied();
    }

    return Object.freeze({
      verified: true,
      principalId: payload.sub,
      adminUserId: payload.adminUserId,
      principalRevision: payload.principalRevision,
      tokenId: payload.jti,
      issuedAt: payload.iat,
      expiresAt: payload.exp,
      operationalAuthority: false,
    });
  } catch {
    return denied();
  }
}
