import assert from "node:assert/strict";
import { test } from "node:test";
import { randomBytes } from "node:crypto";

import {
  resolveWorkforceAuthConfig,
  WORKFORCE_AUTH_ISSUER,
  WORKFORCE_AUTH_AUDIENCE,
  WORKFORCE_AUTH_ENVIRONMENT,
} from "./workforce-auth-config";

const secret = randomBytes(32).toString("hex");

const validEnv = {
  VERCEL_ENV: "development",
  SKIPPER_WORKFORCE_JWT_SECRET: secret,
};

test("dedicated validation configuration accepted", () => {
  const config =
    resolveWorkforceAuthConfig(validEnv);

  assert.equal(config.signingKey.byteLength, 32);
  assert.equal(config.issuer, WORKFORCE_AUTH_ISSUER);
  assert.equal(config.audience, WORKFORCE_AUTH_AUDIENCE);
  assert.equal(
    config.environment,
    WORKFORCE_AUTH_ENVIRONMENT
  );
  assert.equal(config.algorithm, "HS256");
  assert.equal(config.maxTokenAgeSeconds, 300);
  assert.equal(Object.isFrozen(config), true);
});

test("preview configuration accepted", () => {
  assert.equal(
    resolveWorkforceAuthConfig({
      ...validEnv,
      VERCEL_ENV: "preview",
    }).environment,
    "skipper_validation"
  );
});

test("hexadecimal key decoded correctly", () => {
  const config =
    resolveWorkforceAuthConfig(validEnv);

  assert.equal(
    Buffer.from(config.signingKey).toString("hex"),
    secret
  );
});

for (const environment of [
  undefined,
  "",
  "production",
  "test",
  "staging",
  "Production",
  "preview ",
]) {
  test(
    `unapproved environment denied: ${String(environment)}`,
    () => {
      assert.throws(
        () => resolveWorkforceAuthConfig({
          ...validEnv,
          VERCEL_ENV: environment,
        }),
        /configuration unavailable/
      );
    }
  );
}

const invalidSecrets = [
  undefined,
  "",
  "fallback-secret",
  "short-secret",
  "a".repeat(63),
  "a".repeat(65),
  "0".repeat(64),
  "ab".repeat(32),
  "0123456789abcdef".repeat(4),
  "g".repeat(64),
  " " + secret,
  secret + " ",
  secret.toUpperCase(),
];

invalidSecrets.forEach((value, index) => {
  test(`invalid secret rejected: case ${index + 1}`, () => {
    assert.throws(
      () => resolveWorkforceAuthConfig({
        ...validEnv,
        SKIPPER_WORKFORCE_JWT_SECRET: value,
      }),
      /configuration unavailable/
    );
  });
});

test("platform secret cannot substitute for workforce secret", () => {
  assert.throws(
    () => resolveWorkforceAuthConfig({
      VERCEL_ENV: "development",
      JWT_SECRET: secret,
    }),
    /configuration unavailable/
  );
});

test("shared platform signing secret rejected", () => {
  assert.throws(
    () => resolveWorkforceAuthConfig({
      ...validEnv,
      JWT_SECRET: secret,
    }),
    /configuration unavailable/
  );
});

test("case-variant shared secret rejected", () => {
  assert.throws(
    () => resolveWorkforceAuthConfig({
      ...validEnv,
      JWT_SECRET: secret.toUpperCase(),
    }),
    /configuration unavailable/
  );
});

test("independent platform secret permitted", () => {
  const config =
    resolveWorkforceAuthConfig({
      ...validEnv,
      JWT_SECRET: "independent-platform-test-secret",
    });

  assert.equal(config.signingKey.byteLength, 32);
});

test("configuration errors never disclose credentials", () => {
  const invalid = "sensitive-invalid-test-value";

  assert.throws(
    () => resolveWorkforceAuthConfig({
      ...validEnv,
      SKIPPER_WORKFORCE_JWT_SECRET: invalid,
    }),
    error =>
      error instanceof Error &&
      error.message ===
        "Workforce authentication configuration unavailable."
  );
});

test("configuration calls return independent key buffers", () => {
  const first =
    resolveWorkforceAuthConfig(validEnv);

  const second =
    resolveWorkforceAuthConfig(validEnv);

  assert.notEqual(
    first.signingKey,
    second.signingKey
  );

  first.signingKey.fill(0);

  assert.equal(
    Buffer.from(second.signingKey).toString("hex"),
    secret
  );
});
