import assert from "node:assert/strict";
import { test } from "node:test";
import { randomBytes, randomUUID } from "node:crypto";
import { SignJWT } from "jose";

import {
  resolveWorkforceAuthConfig,
} from "./workforce-auth-config";

import {
  WORKFORCE_TOKEN_TYPE,
} from "./workforce-auth-token";

import {
  resolveWorkforcePrincipal,
  WORKFORCE_PRINCIPAL_QUERY,
  type WorkforcePrincipalQueryPort,
} from "./workforce-principal-reader";

async function fixture() {
  const env = {
    VERCEL_ENV: "development",
    SKIPPER_WORKFORCE_JWT_SECRET:
      randomBytes(32).toString("hex"),
  };

  const config =
    resolveWorkforceAuthConfig(env);

  const principalId = randomUUID();
  const now = Math.floor(Date.now() / 1000);

  const token = await new SignJWT({
    iss: config.issuer,
    aud: config.audience,
    sub: principalId,
    jti: randomUUID(),
    iat: now,
    exp: now + 300,
    environment: config.environment,
    scope: "workforce-request",
    adminUserId: 1,
    principalRevision: 1,
  })
    .setProtectedHeader({
      alg: "HS256",
      typ: WORKFORCE_TOKEN_TYPE,
    })
    .sign(config.signingKey);

  const record = {
    principalId,
    adminUserId: 1,
    environment: config.environment,
    status: "active",
    revision: 1,
  };

  return { env, token, record };
}

function harness(rows: unknown) {
  const calls: Array<{
    sql: string;
    parameters: [string];
  }> = [];

  let connections = 0;

  const connection: WorkforcePrincipalQueryPort = {
    async execute(sql, parameters) {
      calls.push({ sql, parameters });
      return [rows, []] as const;
    },
  };

  return {
    calls,
    get connections() {
      return connections;
    },
    async withConnection<T>(
      run: (
        connection: WorkforcePrincipalQueryPort
      ) => Promise<T>
    ): Promise<T> {
      connections++;
      return run(connection);
    },
  };
}

test("signed token and trusted principal bind", async () => {
  const { env, token, record } = await fixture();
  const db = harness([record]);

  const result = await resolveWorkforcePrincipal(
    token,
    { env, withConnection: db.withConnection }
  );

  assert.deepEqual(result, {
    bound: true,
    principalId: record.principalId,
    adminUserId: 1,
    revision: 1,
    scope: "workforce-request",
    operationalAuthority: false,
  });

  assert.equal(db.connections, 1);
  assert.equal(db.calls.length, 1);

  assert.deepEqual(db.calls[0], {
    sql: WORKFORCE_PRINCIPAL_QUERY,
    parameters: [record.principalId],
  });
});

test("query uses parameterized principal UUID", () => {
  assert.match(
    WORKFORCE_PRINCIPAL_QUERY,
    /WHERE principalId = \?/
  );
});

test("query limits registry results", () => {
  assert.match(
    WORKFORCE_PRINCIPAL_QUERY,
    /LIMIT 2$/
  );
});

test("query uses exact restricted registry", () => {
  assert.match(
    WORKFORCE_PRINCIPAL_QUERY,
    /FROM skipper_workforce_principals/
  );

  assert.doesNotMatch(
    WORKFORCE_PRINCIPAL_QUERY,
    /SELECT\s+\*/i
  );
});

for (const [index, token] of [
  null,
  undefined,
  {},
  "invalid",
  "a.b.c",
  1,
].entries()) {
  test(`invalid token denied before database: ${index + 1}`,
    async () => {
      const { env, record } = await fixture();
      const db = harness([record]);

      assert.deepEqual(
        await resolveWorkforcePrincipal(
          token,
          { env, withConnection: db.withConnection }
        ),
        {
          bound: false,
          reason: "workforce-token-invalid",
        }
      );

      assert.equal(db.connections, 0);
      assert.equal(db.calls.length, 0);
    }
  );
}

test("production denied before database", async () => {
  const { env, token, record } = await fixture();
  const db = harness([record]);

  assert.deepEqual(
    await resolveWorkforcePrincipal(
      token,
      {
        env: { ...env, VERCEL_ENV: "production" },
        withConnection: db.withConnection,
      }
    ),
    {
      bound: false,
      reason: "workforce-token-invalid",
    }
  );

  assert.equal(db.connections, 0);
});

test("wrong signing key denied before database", async () => {
  const { env, token, record } = await fixture();
  const db = harness([record]);

  assert.deepEqual(
    await resolveWorkforcePrincipal(
      token,
      {
        env: {
          ...env,
          SKIPPER_WORKFORCE_JWT_SECRET:
            randomBytes(32).toString("hex"),
        },
        withConnection: db.withConnection,
      }
    ),
    {
      bound: false,
      reason: "workforce-token-invalid",
    }
  );

  assert.equal(db.connections, 0);
});

test("empty registry denies signed token", async () => {
  const { env, token } = await fixture();
  const db = harness([]);

  assert.deepEqual(
    await resolveWorkforcePrincipal(
      token,
      { env, withConnection: db.withConnection }
    ),
    {
      bound: false,
      reason: "principal-not-found",
    }
  );
});

test("duplicate registry rows denied", async () => {
  const { env, token, record } = await fixture();
  const db = harness([record, record]);

  assert.deepEqual(
    await resolveWorkforcePrincipal(
      token,
      { env, withConnection: db.withConnection }
    ),
    {
      bound: false,
      reason: "invalid-principal-record",
    }
  );
});

for (const status of ["suspended", "revoked"]) {
  test(`${status} registry principal denied`, async () => {
    const { env, token, record } = await fixture();
    const db = harness([{ ...record, status }]);

    assert.deepEqual(
      await resolveWorkforcePrincipal(
        token,
        { env, withConnection: db.withConnection }
      ),
      {
        bound: false,
        reason: "principal-inactive",
      }
    );
  });
}

test("administrator account mismatch denied", async () => {
  const { env, token, record } = await fixture();
  const db = harness([
    { ...record, adminUserId: 2 },
  ]);

  assert.deepEqual(
    await resolveWorkforcePrincipal(
      token,
      { env, withConnection: db.withConnection }
    ),
    {
      bound: false,
      reason: "principal-account-mismatch",
    }
  );
});

test("principal UUID mismatch denied", async () => {
  const { env, token, record } = await fixture();
  const db = harness([
    { ...record, principalId: randomUUID() },
  ]);

  assert.deepEqual(
    await resolveWorkforcePrincipal(
      token,
      { env, withConnection: db.withConnection }
    ),
    {
      bound: false,
      reason: "principal-identity-mismatch",
    }
  );
});

test("connection failure sanitized", async () => {
  const { env, token } = await fixture();

  assert.deepEqual(
    await resolveWorkforcePrincipal(
      token,
      {
        env,
        async withConnection() {
          throw new Error("private connection detail");
        },
      }
    ),
    {
      bound: false,
      reason: "principal-source-unavailable",
    }
  );
});

test("query failure sanitized", async () => {
  const { env, token } = await fixture();

  assert.deepEqual(
    await resolveWorkforcePrincipal(
      token,
      {
        env,
        withConnection: run =>
          run({
            async execute() {
              throw new Error("private database detail");
            },
          }),
      }
    ),
    {
      bound: false,
      reason: "principal-source-unavailable",
    }
  );
});

test("stalled registry query fails closed", async () => {
  const { env, token } = await fixture();

  assert.deepEqual(
    await resolveWorkforcePrincipal(
      token,
      {
        env,
        withConnection: run =>
          run({
            execute: () =>
              new Promise<readonly [unknown, unknown]>(
                () => {}
              ),
          }),
      }
    ),
    {
      bound: false,
      reason: "principal-source-unavailable",
    }
  );
});

test("stale signed revision denied after registry advancement",
  async () => {
    const { env, token, record } = await fixture();
    const db = harness([
      { ...record, revision: 9 },
    ]);

    const result = await resolveWorkforcePrincipal(
      token,
      { env, withConnection: db.withConnection }
    );

    assert.deepEqual(result, {
      bound: false,
      reason: "principal-revision-mismatch",
    });
  }
);
