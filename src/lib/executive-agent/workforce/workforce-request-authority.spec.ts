import assert from "node:assert/strict";
import { test } from "node:test";
import { randomBytes, randomUUID } from "node:crypto";
import { SignJWT } from "jose";

import {
  resolveWorkforceRequestAuthority,
  WORKFORCE_REQUEST_AUTHORITY_QUERY,
} from "./workforce-request-authority";

const secret = randomBytes(32);

const env = {
  VERCEL_ENV: "development",
  SKIPPER_WORKFORCE_JWT_SECRET:
    secret.toString("hex"),
};

const principalId = randomUUID();
const adminUserId = 42;

const validRow = {
  principalId,
  adminUserId,
  environment: "skipper_validation",
  status: "active",
  revision: 1,
  accountId: adminUserId,
  isActive: 1,
  isApproved: 1,
};

async function issueToken(
  overrides: Record<string, unknown> = {},
  signingKey = secret
) {
  const now = Math.floor(Date.now() / 1000);

  return new SignJWT({
    adminUserId,
    environment: "skipper_validation",
    scope: "workforce-request",
    principalRevision: 1,
    iss: "urn:troothhurtz:skipper:workforce:validation",
    aud: "urn:troothhurtz:skipper:workforce:request",
    sub: principalId,
    jti: randomUUID(),
    iat: now,
    exp: now + 240,
    ...overrides,
  })
    .setProtectedHeader({
      alg: "HS256",
      typ: "skipper-workforce+jwt",
    })
    .sign(signingKey);
}

function fixture(
  rows: unknown = [validRow],
  options: {
    connectionFailure?: boolean;
    queryFailure?: boolean;
    closeFailure?: boolean;
  } = {}
) {
  let connections = 0;
  let queries = 0;

  const dependencies = {
    env,

    async withConnection<T>(
      run: (connection: {
        execute(
          sql: string,
          parameters: [string, number]
        ): Promise<readonly [unknown, unknown]>;
      }) => Promise<T>
    ): Promise<T> {
      connections++;

      if (options.connectionFailure) {
        throw new Error("Private connection failure");
      }

      const result = await run({
        async execute(sql, parameters) {
          queries++;

          assert.equal(
            sql,
            WORKFORCE_REQUEST_AUTHORITY_QUERY
          );

          assert.deepEqual(parameters, [
            principalId,
            adminUserId,
          ]);

          if (options.queryFailure) {
            throw new Error("Private query failure");
          }

          return [rows, []] as const;
        },
      });

      if (options.closeFailure) {
        throw new Error("Private close failure");
      }

      return result;
    },
  };

  return {
    dependencies,
    connections: () => connections,
    queries: () => queries,
  };
}

test("valid principal and approved account authorized", async () => {
  const f = fixture();

  const result =
    await resolveWorkforceRequestAuthority(
      await issueToken(),
      f.dependencies
    );

  assert.deepEqual(result, {
    authorized: true,
    principalId,
    adminUserId,
    revision: 1,
    scope: "workforce-request",
    operationalAuthority: false,
  });

  assert.equal(Object.isFrozen(result), true);
  assert.equal(f.connections(), 1);
  assert.equal(f.queries(), 1);
});

test("database boolean flags accepted", async () => {
  const f = fixture([{
    ...validRow,
    isActive: true,
    isApproved: true,
  }]);

  const result =
    await resolveWorkforceRequestAuthority(
      await issueToken(),
      f.dependencies
    );

  assert.equal(result.authorized, true);
});

for (const [label, overrides] of [
  ["suspended principal", { status: "suspended" }],
  ["revoked principal", { status: "revoked" }],
  ["stale revision", { revision: 2 }],
  ["invalid revision", { revision: 0 }],
  ["string revision", { revision: "1" }],
  ["substituted principal", { principalId: randomUUID() }],
  ["substituted principal account", { adminUserId: 43 }],
  ["foreign environment", { environment: "production" }],
  ["unknown principal status", { status: "unknown" }],
] as const) {
  test(`${label} denied`, async () => {
    const f = fixture([{
      ...validRow,
      ...overrides,
    }]);

    const result =
      await resolveWorkforceRequestAuthority(
        await issueToken(),
        f.dependencies
      );

    assert.deepEqual(result, {
      authorized: false,
      reason: "workforce-principal-denied",
    });

    assert.equal(f.queries(), 1);
  });
}

for (const [label, overrides] of [
  ["inactive account", { isActive: 0 }],
  ["unapproved account", { isApproved: 0 }],
  ["substituted account", { accountId: 43 }],
  ["missing account identity", { accountId: null }],
  ["string account identity", { accountId: "42" }],
  ["invalid active flag", { isActive: 2 }],
  ["invalid approved flag", { isApproved: "1" }],
  ["null approved flag", { isApproved: null }],
] as const) {
  test(`${label} denied`, async () => {
    const f = fixture([{
      ...validRow,
      ...overrides,
    }]);

    const result =
      await resolveWorkforceRequestAuthority(
        await issueToken(),
        f.dependencies
      );

    assert.deepEqual(result, {
      authorized: false,
      reason: "workforce-account-denied",
    });
  });
}

const {
  revision: omittedRevision,
  ...incompleteRow
} = validRow;

for (const [label, rows] of [
  ["missing identity", []],
  ["duplicate identities", [validRow, validRow]],
  ["null response", null],
  ["non-array response", validRow],
  ["null record", [null]],
  ["primitive record", [42]],
  ["array record", [[]]],
  ["incomplete record", [incompleteRow]],
  ["unexpected field", [{
    ...validRow,
    unexpected: true,
  }]],
] as const) {
  test(`${label} denied`, async () => {
    const f = fixture(rows);

    const result =
      await resolveWorkforceRequestAuthority(
        await issueToken(),
        f.dependencies
      );

    assert.deepEqual(result, {
      authorized: false,
      reason: "workforce-identity-invalid",
    });
  });
}

for (const credential of [
  null,
  undefined,
  42,
  "",
  "ordinary-platform-cookie",
  "malformed.jwt.token",
]) {
  test(`invalid credential denied: ${String(credential)}`, async () => {
    const f = fixture();

    const result =
      await resolveWorkforceRequestAuthority(
        credential,
        f.dependencies
      );

    assert.equal(result.authorized, false);
    assert.equal(f.connections(), 0);
    assert.equal(f.queries(), 0);
  });
}

for (const [label, overrides] of [
  ["wrong issuer", { iss: "platform" }],
  ["wrong audience", { aud: "platform" }],
  ["wrong environment", { environment: "production" }],
  ["wrong scope", { scope: "admin" }],
  ["invalid signed revision", { principalRevision: 0 }],
  ["expired token", {
    iat: Math.floor(Date.now() / 1000) - 300,
    exp: Math.floor(Date.now() / 1000) - 1,
  }],
] as const) {
  test(`${label} rejected before database access`, async () => {
    const f = fixture();

    const result =
      await resolveWorkforceRequestAuthority(
        await issueToken(overrides),
        f.dependencies
      );

    assert.equal(result.authorized, false);
    assert.equal(f.connections(), 0);
  });
}

test("incorrect signing key rejected", async () => {
  const f = fixture();

  const result =
    await resolveWorkforceRequestAuthority(
      await issueToken({}, randomBytes(32)),
      f.dependencies
    );

  assert.equal(result.authorized, false);
  assert.equal(f.connections(), 0);
});

test("production environment rejected", async () => {
  const f = fixture();

  const result =
    await resolveWorkforceRequestAuthority(
      await issueToken(),
      {
        ...f.dependencies,
        env: {
          ...env,
          VERCEL_ENV: "production",
        },
      }
    );

  assert.equal(result.authorized, false);
  assert.equal(f.connections(), 0);
});

for (const failure of [
  "connectionFailure",
  "queryFailure",
  "closeFailure",
] as const) {
  test(`${failure} sanitized and denied`, async () => {
    const f = fixture(
      [validRow],
      { [failure]: true }
    );

    const result =
      await resolveWorkforceRequestAuthority(
        await issueToken(),
        f.dependencies
      );

    assert.deepEqual(result, {
      authorized: false,
      reason: "workforce-identity-source-unavailable",
    });
  });
}

test("query is bounded and parameterized", () => {
  assert.match(
    WORKFORCE_REQUEST_AUTHORITY_QUERY,
    /INNER JOIN/i
  );

  assert.match(
    WORKFORCE_REQUEST_AUTHORITY_QUERY,
    /LIMIT 2$/i
  );

  assert.equal(
    WORKFORCE_REQUEST_AUTHORITY_QUERY
      .split("?").length - 1,
    2
  );

  assert.doesNotMatch(
    WORKFORCE_REQUEST_AUTHORITY_QUERY,
    /\b(INSERT|UPDATE|DELETE|ALTER|DROP)\b/i
  );
});
