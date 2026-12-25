import assert from "node:assert/strict";
import { test } from "node:test";
import { SignJWT } from "jose";

import {
  resolveWorkforceAuthConfig,
} from "./workforce-auth-config";

import {
  WORKFORCE_TOKEN_TYPE,
} from "./workforce-auth-token";

import {
  revalidateWorkforceTransactionalIdentity,
  WORKFORCE_PRINCIPAL_LOCK_SQL,
  WORKFORCE_ACCOUNT_LOCK_SQL,
  type WorkforceIdentityLockPort,
} from "./workforce-transactional-identity";

import {
  WorkforceVerificationTimeoutError,
} from "./workforce-database-deadline";

const ENV = Object.freeze({
  VERCEL_ENV: "development",
  SKIPPER_WORKFORCE_JWT_SECRET:
    "000102030405060708090a0b0c0d0e0f" +
    "101112131415161718191a1b1c1d1e1f",
});

const PRINCIPAL =
  "5a2f0000-0000-4000-8000-000000000001";

const TOKEN_ID =
  "5a2f0000-0000-4000-8000-000000000099";

const PRINCIPAL_ROW = Object.freeze({
  principalId: PRINCIPAL,
  adminUserId: 1,
  environment: "skipper_validation",
  status: "active",
  revision: 1,
});

const ACCOUNT_ROW = Object.freeze({
  id: 1,
  isActive: 1,
  isApproved: 1,
});

async function issueTestToken(
  overrides: Record<string, unknown> = {}
) {
  const config = resolveWorkforceAuthConfig(ENV);

  const now = Math.floor(Date.now() / 1000);

  return new SignJWT({
    iss: config.issuer,
    aud: config.audience,
    sub: PRINCIPAL,
    jti: TOKEN_ID,
    iat: now,
    exp: now + 120,
    environment: config.environment,
    scope: "workforce-request",
    adminUserId: 1,
    principalRevision: 1,
    ...overrides,
  })
    .setProtectedHeader({
      alg: config.algorithm,
      typ: WORKFORCE_TOKEN_TYPE,
    })
    .sign(config.signingKey);
}

type Options = {
  principalRows?: unknown;
  accountRows?: unknown;
  principalError?: Error;
  accountError?: Error;
  malformedPrincipal?: boolean;
  malformedAccount?: boolean;
};

function fixture(options: Options = {}) {
  const calls: {
    sql: string;
    parameters: readonly (string | number)[];
  }[] = [];

  const port: WorkforceIdentityLockPort = {
    async execute(sql, parameters) {
      calls.push({
        sql,
        parameters: [...parameters],
      });

      if (sql === WORKFORCE_PRINCIPAL_LOCK_SQL) {
        if (options.principalError) {
          throw options.principalError;
        }

        if (options.malformedPrincipal) {
          return [null, []];
        }

        return [
          options.principalRows ?? [PRINCIPAL_ROW],
          [],
        ];
      }

      if (sql === WORKFORCE_ACCOUNT_LOCK_SQL) {
        if (options.accountError) {
          throw options.accountError;
        }

        if (options.malformedAccount) {
          return [{ affectedRows: 1 }, []];
        }

        return [
          options.accountRows ?? [ACCOUNT_ROW],
          [],
        ];
      }

      throw new Error("Unexpected SQL statement.");
    },
  };

  return { port, calls };
}

test("valid identity locks principal before account", async () => {
  const { port, calls } = fixture();

  const result =
    await revalidateWorkforceTransactionalIdentity(
      port,
      await issueTestToken(),
      1,
      ENV
    );

  assert.equal(result.principalId, PRINCIPAL);
  assert.equal(result.adminUserId, 1);
  assert.equal(result.principalRevision, 1);
  assert.equal(result.principalValidated, true);
  assert.equal(result.accountValidated, true);

  assert.equal(result.mutationAuthorized, false);
  assert.equal(result.operationalAuthority, false);
  assert.equal(result.credentialIssuanceAuthorized, false);
  assert.equal(Object.isFrozen(result), true);

  assert.deepEqual(calls, [
    {
      sql: WORKFORCE_PRINCIPAL_LOCK_SQL,
      parameters: [PRINCIPAL, 1],
    },
    {
      sql: WORKFORCE_ACCOUNT_LOCK_SQL,
      parameters: [1],
    },
  ]);
});

test("locking statements remain separate and bounded", () => {
  for (const sql of [
    WORKFORCE_PRINCIPAL_LOCK_SQL,
    WORKFORCE_ACCOUNT_LOCK_SQL,
  ]) {
    assert.match(sql, /^SELECT\b/);
    assert.match(sql, /LIMIT 2\s+FOR UPDATE NOWAIT$/);
    assert.doesNotMatch(sql, /\bJOIN\b/i);
  }
});

for (const [name, rows] of [
  ["missing principal", []],
  ["duplicate principal", [PRINCIPAL_ROW, PRINCIPAL_ROW]],
  ["suspended principal", [
    { ...PRINCIPAL_ROW, status: "suspended" },
  ]],
  ["revoked principal", [
    { ...PRINCIPAL_ROW, status: "revoked" },
  ]],
  ["revision mismatch", [
    { ...PRINCIPAL_ROW, revision: 2 },
  ]],
  ["principal account mismatch", [
    { ...PRINCIPAL_ROW, adminUserId: 2 },
  ]],
  ["principal identity mismatch", [
    { ...PRINCIPAL_ROW, principalId: TOKEN_ID },
  ]],
  ["principal environment mismatch", [
    { ...PRINCIPAL_ROW, environment: "production" },
  ]],
  ["unexpected principal fields", [
    { ...PRINCIPAL_ROW, unexpected: true },
  ]],
] as const) {
  test(`${name} prevents account locking`, async () => {
    const { port, calls } = fixture({
      principalRows: rows,
    });

    await assert.rejects(
      revalidateWorkforceTransactionalIdentity(
        port,
        await issueTestToken(),
        1,
        ENV
      )
    );

    assert.equal(calls.length, 1);
    assert.equal(
      calls[0].sql,
      WORKFORCE_PRINCIPAL_LOCK_SQL
    );
  });
}

for (const [name, rows] of [
  ["missing account", []],
  ["duplicate account", [ACCOUNT_ROW, ACCOUNT_ROW]],
  ["inactive account", [
    { ...ACCOUNT_ROW, isActive: 0 },
  ]],
  ["unapproved account", [
    { ...ACCOUNT_ROW, isApproved: 0 },
  ]],
  ["account identity mismatch", [
    { ...ACCOUNT_ROW, id: 2 },
  ]],
  ["invalid account boolean", [
    { ...ACCOUNT_ROW, isActive: "1" },
  ]],
  ["unexpected account fields", [
    { ...ACCOUNT_ROW, unexpected: true },
  ]],
] as const) {
  test(`${name} denies transactional identity`, async () => {
    const { port, calls } = fixture({
      accountRows: rows,
    });

    await assert.rejects(
      revalidateWorkforceTransactionalIdentity(
        port,
        await issueTestToken(),
        1,
        ENV
      )
    );

    assert.equal(calls.length, 2);
  });
}

test("invalid token dispatches no SQL", async () => {
  const { port, calls } = fixture();

  await assert.rejects(
    revalidateWorkforceTransactionalIdentity(
      port,
      "invalid-token",
      1,
      ENV
    )
  );

  assert.equal(calls.length, 0);
});

test("expired token dispatches no SQL", async () => {
  const { port, calls } = fixture();

  const now = Math.floor(Date.now() / 1000);

  const token = await issueTestToken({
    iat: now - 120,
    exp: now - 1,
  });

  await assert.rejects(
    revalidateWorkforceTransactionalIdentity(
      port,
      token,
      1,
      ENV
    )
  );

  assert.equal(calls.length, 0);
});

test("expected owner mismatch dispatches no SQL", async () => {
  const { port, calls } = fixture();

  await assert.rejects(
    revalidateWorkforceTransactionalIdentity(
      port,
      await issueTestToken(),
      2,
      ENV
    )
  );

  assert.equal(calls.length, 0);
});

test("production environment dispatches no SQL", async () => {
  const { port, calls } = fixture();

  await assert.rejects(
    revalidateWorkforceTransactionalIdentity(
      port,
      await issueTestToken(),
      1,
      {
        ...ENV,
        VERCEL_ENV: "production",
      }
    )
  );

  assert.equal(calls.length, 0);
});

test("principal lock failure prevents account query", async () => {
  const { port, calls } = fixture({
    principalError: new Error("Simulated lock conflict"),
  });

  await assert.rejects(
    revalidateWorkforceTransactionalIdentity(
      port,
      await issueTestToken(),
      1,
      ENV
    )
  );

  assert.equal(calls.length, 1);
});

test("account lock failure denies identity", async () => {
  const { port, calls } = fixture({
    accountError: new Error("Simulated lock conflict"),
  });

  await assert.rejects(
    revalidateWorkforceTransactionalIdentity(
      port,
      await issueTestToken(),
      1,
      ENV
    )
  );

  assert.equal(calls.length, 2);
});

test("principal timeout preserves timeout classification", async () => {
  const { port, calls } = fixture({
    principalError:
      new WorkforceVerificationTimeoutError(),
  });

  await assert.rejects(
    revalidateWorkforceTransactionalIdentity(
      port,
      await issueTestToken(),
      1,
      ENV
    ),
    WorkforceVerificationTimeoutError
  );

  assert.equal(calls.length, 1);
});

test("account timeout preserves timeout classification", async () => {
  const { port, calls } = fixture({
    accountError:
      new WorkforceVerificationTimeoutError(),
  });

  await assert.rejects(
    revalidateWorkforceTransactionalIdentity(
      port,
      await issueTestToken(),
      1,
      ENV
    ),
    WorkforceVerificationTimeoutError
  );

  assert.equal(calls.length, 2);
});

test("malformed principal response is rejected", async () => {
  const { port, calls } = fixture({
    malformedPrincipal: true,
  });

  await assert.rejects(
    revalidateWorkforceTransactionalIdentity(
      port,
      await issueTestToken(),
      1,
      ENV
    )
  );

  assert.equal(calls.length, 1);
});

test("malformed account response is rejected", async () => {
  const { port, calls } = fixture({
    malformedAccount: true,
  });

  await assert.rejects(
    revalidateWorkforceTransactionalIdentity(
      port,
      await issueTestToken(),
      1,
      ENV
    )
  );

  assert.equal(calls.length, 2);
});

// IN-FLIGHT CREDENTIAL EXPIRATION

for (const stage of [
  "principal",
  "account",
] as const) {

  test(
    `token expiration during ${stage} locking denies identity`,
    async t => {

      const now = Math.floor(Date.now() / 1000);

      const token = await issueTestToken({
        iat: now,
        exp: now + 60,
      });

      t.mock.timers.enable({
        apis: ["Date"],
        now: now * 1000,
      });

      const { port, calls } = fixture();

      const wrapped: WorkforceIdentityLockPort = {
        async execute(sql, parameters) {

          const result =
            await port.execute(sql, parameters);

          if (
            (
              stage === "principal" &&
              sql === WORKFORCE_PRINCIPAL_LOCK_SQL
            ) ||
            (
              stage === "account" &&
              sql === WORKFORCE_ACCOUNT_LOCK_SQL
            )
          ) {
            t.mock.timers.setTime(
              (now + 61) * 1000
            );
          }

          return result;
        },
      };

      await assert.rejects(
        revalidateWorkforceTransactionalIdentity(
          wrapped,
          token,
          1,
          ENV
        )
      );

      assert.equal(
        calls.length,
        stage === "principal" ? 1 : 2
      );
    }
  );
}

test(
  "unexpired credential remains valid during bounded locking",
  async t => {

    const now = Math.floor(Date.now() / 1000);

    const token = await issueTestToken({
      iat: now,
      exp: now + 60,
    });

    t.mock.timers.enable({
      apis: ["Date"],
      now: now * 1000,
    });

    const { port, calls } = fixture();

    const wrapped: WorkforceIdentityLockPort = {
      async execute(sql, parameters) {

        const result =
          await port.execute(sql, parameters);

        t.mock.timers.setTime(
          Date.now() + 10000
        );

        return result;
      },
    };

    const result =
      await revalidateWorkforceTransactionalIdentity(
        wrapped,
        token,
        1,
        ENV
      );

    assert.equal(calls.length, 2);
    assert.equal(result.principalValidated, true);
    assert.equal(result.accountValidated, true);
    assert.equal(result.expiresAt, now + 60);
    assert.equal(result.mutationAuthorized, false);
    assert.equal(result.operationalAuthority, false);
  }
);

test(
  "credential expiring exactly at account response is denied",
  async t => {

    const now = Math.floor(Date.now() / 1000);

    const token = await issueTestToken({
      iat: now,
      exp: now + 60,
    });

    t.mock.timers.enable({
      apis: ["Date"],
      now: now * 1000,
    });

    const { port, calls } = fixture();

    const wrapped: WorkforceIdentityLockPort = {
      async execute(sql, parameters) {

        const result =
          await port.execute(sql, parameters);

        if (sql === WORKFORCE_ACCOUNT_LOCK_SQL) {
          t.mock.timers.setTime(
            (now + 60) * 1000
          );
        }

        return result;
      },
    };

    await assert.rejects(
      revalidateWorkforceTransactionalIdentity(
        wrapped,
        token,
        1,
        ENV
      )
    );

    assert.equal(calls.length, 2);
  }
);
