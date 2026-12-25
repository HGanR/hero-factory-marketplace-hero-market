import assert from "node:assert/strict";
import { test } from "node:test";
import { randomBytes, randomUUID } from "node:crypto";
import { SignJWT, type JWTPayload } from "jose";

import {
  resolveWorkforceAuthConfig,
} from "./workforce-auth-config";

import {
  verifyWorkforceToken,
  WORKFORCE_TOKEN_TYPE,
} from "./workforce-auth-token";

const env = {
  VERCEL_ENV: "development",
  SKIPPER_WORKFORCE_JWT_SECRET:
    randomBytes(32).toString("hex"),
};

const config =
  resolveWorkforceAuthConfig(env);

const denied = {
  verified: false,
  reason: "workforce-token-invalid",
};

function claims(): JWTPayload {
  const now = Math.floor(Date.now() / 1000);

  return {
    iss: config.issuer,
    aud: config.audience,
    sub: randomUUID(),
    jti: randomUUID(),
    iat: now,
    exp: now + 300,
    environment: config.environment,
    scope: "workforce-request",
    adminUserId: 1,
    principalRevision: 1,
  };
}

async function sign(
  payload: JWTPayload,
  key = config.signingKey,
  typ = WORKFORCE_TOKEN_TYPE
) {
  return new SignJWT(payload)
    .setProtectedHeader({
      alg: "HS256",
      typ,
    })
    .sign(key);
}

test("valid workforce token verified", async () => {
  const payload = claims();

  const result =
    await verifyWorkforceToken(
      await sign(payload),
      env
    );

  assert.deepEqual(result, {
    verified: true,
    principalId: payload.sub,
    adminUserId: 1,
    principalRevision: 1,
    tokenId: payload.jti,
    issuedAt: payload.iat,
    expiresAt: payload.exp,
    operationalAuthority: false,
  });

  assert.equal(Object.isFrozen(result), true);
});

test("preview verification permitted", async () => {
  const result =
    await verifyWorkforceToken(
      await sign(claims()),
      { ...env, VERCEL_ENV: "preview" }
    );

  assert.equal(result.verified, true);
});

test("wrong signing key rejected", async () => {
  assert.deepEqual(
    await verifyWorkforceToken(
      await sign(claims(), randomBytes(32)),
      env
    ),
    denied
  );
});

test("ordinary platform token rejected", async () => {
  const token = await sign({
    userId: 1,
    isAdmin: true,
    username: "synthetic-admin",
  });

  assert.deepEqual(
    await verifyWorkforceToken(token, env),
    denied
  );
});

test("wrong token type rejected", async () => {
  assert.deepEqual(
    await verifyWorkforceToken(
      await sign(
        claims(),
        config.signingKey,
        "JWT"
      ),
      env
    ),
    denied
  );
});

for (const field of [
  "iss", "aud", "sub", "iat", "exp",
  "jti", "environment", "scope",
  "adminUserId",
  "principalRevision",
]) {
  test(`missing ${field} rejected`, async () => {
    const payload = claims();
    delete payload[field];

    assert.deepEqual(
      await verifyWorkforceToken(
        await sign(payload),
        env
      ),
      denied
    );
  });
}

const invalidClaims = [
  ["iss", "platform-production"],
  ["aud", "marketplace"],
  ["aud", [config.audience, "marketplace"]],
  ["environment", "hero-market"],
  ["scope", "workforce-execution"],
  ["adminUserId", "1"],
  ["adminUserId", 0],
  ["adminUserId", -1],
  ["adminUserId", 1.5],
  ["adminUserId", 2147483648],
  ["sub", "1"],
  ["sub", "production-admin"],
  ["jti", "invalid-token-id"],
  ["operationalAuthority", true],
  ["isAdmin", true],
  ["userId", 1],
] as const;

invalidClaims.forEach(([field, value], index) => {
  test(`invalid claim ${field}: ${index + 1}`, async () => {
    const payload = {
      ...claims(),
      [field]: value,
    };

    assert.deepEqual(
      await verifyWorkforceToken(
        await sign(payload),
        env
      ),
      denied
    );
  });
});

test("expired token rejected", async () => {
  const now = Math.floor(Date.now() / 1000);

  assert.deepEqual(
    await verifyWorkforceToken(
      await sign({
        ...claims(),
        iat: now - 300,
        exp: now - 1,
      }),
      env
    ),
    denied
  );
});

test("future issued-at rejected", async () => {
  const now = Math.floor(Date.now() / 1000);

  assert.deepEqual(
    await verifyWorkforceToken(
      await sign({
        ...claims(),
        iat: now + 60,
        exp: now + 120,
      }),
      env
    ),
    denied
  );
});

test("excessive lifetime rejected", async () => {
  const payload = claims();
  payload.exp = payload.iat! + 301;

  assert.deepEqual(
    await verifyWorkforceToken(
      await sign(payload),
      env
    ),
    denied
  );
});

test("fractional timestamp rejected", async () => {
  const payload = claims();
  payload.exp = payload.exp! - 0.5;

  assert.deepEqual(
    await verifyWorkforceToken(
      await sign(payload),
      env
    ),
    denied
  );
});

test("principal and token identifiers must differ", async () => {
  const payload = claims();
  payload.jti = payload.sub;

  assert.deepEqual(
    await verifyWorkforceToken(
      await sign(payload),
      env
    ),
    denied
  );
});

test("production environment rejected", async () => {
  assert.deepEqual(
    await verifyWorkforceToken(
      await sign(claims()),
      { ...env, VERCEL_ENV: "production" }
    ),
    denied
  );
});

test("missing dedicated secret rejected", async () => {
  assert.deepEqual(
    await verifyWorkforceToken(
      await sign(claims()),
      { VERCEL_ENV: "development" }
    ),
    denied
  );
});

for (const [index, value] of [
  null,
  undefined,
  1,
  {},
  "",
  "invalid",
  "a.b.c",
  "a".repeat(4097),
].entries()) {
  test(`malformed token rejected: ${index + 1}`, async () => {
    assert.deepEqual(
      await verifyWorkforceToken(value, env),
      denied
    );
  });
}

test("modified signature rejected", async () => {
  const token = await sign(claims());
  const parts = token.split(".");

  parts[2] =
    (parts[2][0] === "A" ? "B" : "A") +
    parts[2].slice(1);

  assert.deepEqual(
    await verifyWorkforceToken(
      parts.join("."),
      env
    ),
    denied
  );
});

test("unexpected protected header rejected", async () => {
  const token = await new SignJWT(claims())
    .setProtectedHeader({
      alg: "HS256",
      typ: WORKFORCE_TOKEN_TYPE,
      kid: "unexpected-key",
    })
    .sign(config.signingKey);

  assert.deepEqual(
    await verifyWorkforceToken(token, env),
    denied
  );
});
