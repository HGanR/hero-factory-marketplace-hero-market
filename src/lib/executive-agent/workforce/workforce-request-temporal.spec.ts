import assert from "node:assert/strict";
import { test } from "node:test";
import { randomBytes, randomUUID } from "node:crypto";
import { SignJWT } from "jose";
import { performance } from "node:perf_hooks";

import {
  resolveWorkforceRequestAuthority,
  WORKFORCE_REQUEST_AUTHORITY_QUERY,
} from "./workforce-request-authority";

const secret = randomBytes(32);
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

function environment() {
  return {
    VERCEL_ENV: "development",
    SKIPPER_WORKFORCE_JWT_SECRET:
      secret.toString("hex"),
  };
}

async function issueToken(lifetime = 240) {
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
    exp: now + lifetime,
  })
    .setProtectedHeader({
      alg: "HS256",
      typ: "skipper-workforce+jwt",
    })
    .sign(secret);
}

function fixture(
  operation: () => Promise<unknown>
) {
  const env = environment();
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

      return run({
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

          return [
            await operation(),
            [],
          ] as const;
        },
      });
    },
  };

  return {
    env,
    dependencies,
    connections: () => connections,
    queries: () => queries,
  };
}

test(
  "credential expiration during identity query denies authorization",
  { timeout: 10000 },
  async () => {
    const f = fixture(async () => {
      await new Promise<void>(resolve =>
        setTimeout(resolve, 3100)
      );

      return [validRow];
    });

    const result =
      await resolveWorkforceRequestAuthority(
        await issueToken(3),
        f.dependencies
      );

    assert.deepEqual(result, {
      authorized: false,
      reason: "workforce-token-invalid",
    });

    assert.equal(f.connections(), 1);
    assert.equal(f.queries(), 1);
  }
);

test(
  "stalled identity query fails closed within deadline",
  { timeout: 12000 },
  async () => {
    const f = fixture(
      () => new Promise(() => {})
    );

    const token = await issueToken();
    const started = performance.now();

    const result =
      await resolveWorkforceRequestAuthority(
        token,
        f.dependencies
      );

    const elapsed = performance.now() - started;

    assert.deepEqual(result, {
      authorized: false,
      reason: "workforce-identity-source-unavailable",
    });

    assert.equal(f.connections(), 1);
    assert.equal(f.queries(), 1);
    assert.ok(elapsed >= 4500);
    assert.ok(elapsed < 10000);
  }
);

test(
  "signing credential rotation during verification denies authorization",
  async () => {
    const f = fixture(async () => {
      f.env.SKIPPER_WORKFORCE_JWT_SECRET =
        randomBytes(32).toString("hex");

      return [validRow];
    });

    const result =
      await resolveWorkforceRequestAuthority(
        await issueToken(),
        f.dependencies
      );

    assert.deepEqual(result, {
      authorized: false,
      reason: "workforce-token-invalid",
    });

    assert.equal(f.queries(), 1);
  }
);

test(
  "production environment transition during verification denies authorization",
  async () => {
    const f = fixture(async () => {
      f.env.VERCEL_ENV = "production";

      return [validRow];
    });

    const result =
      await resolveWorkforceRequestAuthority(
        await issueToken(),
        f.dependencies
      );

    assert.deepEqual(result, {
      authorized: false,
      reason: "workforce-token-invalid",
    });

    assert.equal(f.queries(), 1);
  }
);

test(
  "valid credential survives bounded database latency",
  async () => {
    const f = fixture(async () => {
      await new Promise<void>(resolve =>
        setTimeout(resolve, 50)
      );

      return [validRow];
    });

    const result =
      await resolveWorkforceRequestAuthority(
        await issueToken(),
        f.dependencies
      );

    assert.equal(result.authorized, true);

    if (result.authorized) {
      assert.equal(
        result.operationalAuthority,
        false
      );

      assert.equal(
        result.scope,
        "workforce-request"
      );
    }

    assert.equal(f.connections(), 1);
    assert.equal(f.queries(), 1);
  }
);

test(
  "credential expiration during connection cleanup denies authority",
  { timeout: 10000 },
  async () => {
    const f = fixture(async () => [validRow]);

    const result =
      await resolveWorkforceRequestAuthority(
        await issueToken(3),
        {
          ...f.dependencies,

          async withConnection(run) {
            const decision =
              await f.dependencies.withConnection(run);

            await new Promise<void>(resolve =>
              setTimeout(resolve, 3100)
            );

            return decision;
          },
        }
      );

    assert.deepEqual(result, {
      authorized: false,
      reason: "workforce-token-invalid",
    });

    assert.equal(f.connections(), 1);
    assert.equal(f.queries(), 1);
  }
);

test(
  "signing credential rotation during cleanup denies authority",
  async () => {
    const f = fixture(async () => [validRow]);

    const result =
      await resolveWorkforceRequestAuthority(
        await issueToken(),
        {
          ...f.dependencies,

          async withConnection(run) {
            const decision =
              await f.dependencies.withConnection(run);

            f.env.SKIPPER_WORKFORCE_JWT_SECRET =
              randomBytes(32).toString("hex");

            return decision;
          },
        }
      );

    assert.deepEqual(result, {
      authorized: false,
      reason: "workforce-token-invalid",
    });
  }
);

test(
  "production transition during cleanup denies authority",
  async () => {
    const f = fixture(async () => [validRow]);

    const result =
      await resolveWorkforceRequestAuthority(
        await issueToken(),
        {
          ...f.dependencies,

          async withConnection(run) {
            const decision =
              await f.dependencies.withConnection(run);

            f.env.VERCEL_ENV = "production";

            return decision;
          },
        }
      );

    assert.deepEqual(result, {
      authorized: false,
      reason: "workforce-token-invalid",
    });
  }
);

test(
  "valid credential remains authorized after bounded cleanup",
  async () => {
    const f = fixture(async () => [validRow]);

    const result =
      await resolveWorkforceRequestAuthority(
        await issueToken(),
        {
          ...f.dependencies,

          async withConnection(run) {
            const decision =
              await f.dependencies.withConnection(run);

            await new Promise<void>(resolve =>
              setTimeout(resolve, 50)
            );

            return decision;
          },
        }
      );

    assert.equal(result.authorized, true);

    if (result.authorized) {
      assert.equal(result.operationalAuthority, false);
      assert.equal(result.scope, "workforce-request");
      assert.equal(result.revision, 1);
    }

    assert.equal(f.connections(), 1);
    assert.equal(f.queries(), 1);
  }
);
