import assert from "node:assert/strict";
import { test } from "node:test";

import {
  resolveWorkforceDatabaseConfig,
  WORKFORCE_DATABASE_ENV,
} from "./workforce-database-config";

const valid =
  "mysql://3NgLFcqZxAxMK2Q.skipper_wf2:test_password@" +
  "gateway01.us-east-1.prod.aws.tidbcloud.com:4000/skipper_validation";

const platform =
  "mysql://platform_user:test_password@" +
  "gateway01.us-east-1.prod.aws.tidbcloud.com:4000/hero-market";

const env = {
  VERCEL_ENV: "preview",
  DATABASE_URL: platform,
  [WORKFORCE_DATABASE_ENV]: valid,
};

test("dedicated validation configuration accepted", () => {
  const result = resolveWorkforceDatabaseConfig(env);

  assert.equal(result.database, "skipper_validation");
  assert.equal(result.user, "3NgLFcqZxAxMK2Q.skipper_wf2");
  assert.equal(result.port, 4000);
});

test("TLS certificate verification mandatory", () => {
  const result = resolveWorkforceDatabaseConfig(env);

  assert.deepEqual(result.ssl, {
    rejectUnauthorized: true,
    verifyIdentity: true,
  });
});

test("multiple SQL statements disabled", () => {
  assert.equal(
    resolveWorkforceDatabaseConfig(env)
      .multipleStatements,
    false
  );
});

test("connection deadline configured", () => {
  assert.equal(
    resolveWorkforceDatabaseConfig(env)
      .connectTimeout,
    10000
  );
});

test("local validation configuration accepted", () => {
  assert.equal(
    resolveWorkforceDatabaseConfig({
      ...env,
      VERCEL_ENV: undefined,
    }).database,
    "skipper_validation"
  );
});

test("development configuration accepted", () => {
  assert.equal(
    resolveWorkforceDatabaseConfig({
      ...env,
      VERCEL_ENV: "development",
    }).database,
    "skipper_validation"
  );
});

for (const environment of [
  "production",
  "unknown",
  "",
]) {
  test(`environment rejected: ${environment}`, () => {
    assert.throws(() =>
      resolveWorkforceDatabaseConfig({
        ...env,
        VERCEL_ENV: environment,
      })
    );
  });
}

for (const invalid of [
  undefined,
  "",
  "invalid-url",
  "x".repeat(8193),
  " " + valid,
  valid + " ",
  platform,
  valid.replace("skipper_validation", "hero-market"),
  valid.replace("skipper_validation", "test"),
  valid.replace("skipper_validation", ""),
  valid.replace("skipper_validation", "SKIPPER_VALIDATION"),
  valid.replace("skipper_validation", "skipper_validation/"),
  valid.replace("mysql:", "https:"),
  valid.replace("gateway01.us-east-1.prod.aws.tidbcloud.com", "localhost"),
  valid.replace("gateway01.us-east-1.prod.aws.tidbcloud.com", "tidbcloud.com.example.org"),
  valid.replace("3NgLFcqZxAxMK2Q.skipper_wf2", ""),
  valid.replace("test_password", ""),
  valid.replace("3NgLFcqZxAxMK2Q.skipper_wf2", "%00"),
  valid.replace("test_password", "%00"),
  valid.replace("4000", "99999"),
  valid + "?ssl=false",
  valid + "?database=hero-market",
  valid + "#fragment",
]) {
  test(`invalid configuration rejected: ${String(invalid).slice(0, 35)}`, () => {
    assert.throws(
      () => resolveWorkforceDatabaseConfig({
        ...env,
        [WORKFORCE_DATABASE_ENV]: invalid,
      }),
      {
        message:
          "Workforce validation database unavailable.",
      }
    );
  });
}

test("platform credentials cannot be reused", () => {
  assert.throws(() =>
    resolveWorkforceDatabaseConfig({
      ...env,
      [WORKFORCE_DATABASE_ENV]:
        platform.replace(
          "hero-market",
          "skipper_validation"
        ),
    })
  );
});

test("changing password does not bypass account isolation", () => {
  assert.throws(() =>
    resolveWorkforceDatabaseConfig({
      ...env,
      [WORKFORCE_DATABASE_ENV]:
        platform
          .replace("hero-market", "skipper_validation")
          .replace("test_password", "another_password"),
    })
  );
});

test("missing dedicated URL never falls back to platform", () => {
  assert.throws(() =>
    resolveWorkforceDatabaseConfig({
      DATABASE_URL: platform,
    })
  );
});

test("configuration errors do not disclose credentials", () => {
  try {
    resolveWorkforceDatabaseConfig({
      ...env,
      [WORKFORCE_DATABASE_ENV]:
        valid + "?invalid=true",
    });

    assert.fail("Expected rejection.");
  } catch (error) {
    const message = String(error);

    assert.equal(
      message.includes("test_password"),
      false
    );

    assert.equal(
      message.includes("3NgLFcqZxAxMK2Q.skipper_wf2"),
      false
    );
  }
});


test("verified workforce V2 account required", () => {
  for (const user of [
    "3NgLFcqZxAxMK2Q.skipper_wf",
    "3NgLFcqZxAxMK2Q.root",
    "unverified_user",
  ]) {
    assert.throws(() =>
      resolveWorkforceDatabaseConfig({
        ...env,
        [WORKFORCE_DATABASE_ENV]:
          valid.replace(
            "3NgLFcqZxAxMK2Q.skipper_wf2",
            user
          ),
      })
    );
  }
});

test("unverified TiDB gateway rejected", () => {
  assert.throws(() =>
    resolveWorkforceDatabaseConfig({
      ...env,
      [WORKFORCE_DATABASE_ENV]:
        valid.replace(
          "gateway01.us-east-1.prod.aws.tidbcloud.com",
          "another.tidbcloud.com"
        ),
    })
  );
});

test("unverified database port rejected", () => {
  assert.throws(() =>
    resolveWorkforceDatabaseConfig({
      ...env,
      [WORKFORCE_DATABASE_ENV]:
        valid.replace(":4000/", ":3306/"),
    })
  );
});

test("verified database endpoint retained", () => {
  const result = resolveWorkforceDatabaseConfig(env);

  assert.equal(
    result.host,
    "gateway01.us-east-1.prod.aws.tidbcloud.com"
  );

  assert.equal(result.port, 4000);

  assert.equal(
    result.user,
    "3NgLFcqZxAxMK2Q.skipper_wf2"
  );

  assert.equal(result.ssl.verifyIdentity, true);
});
