import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const source = readFileSync(
  new URL(
    "./skipper-commercial-recovery-admin-transaction.ts",
    import.meta.url
  ),
  "utf8"
);

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
    strict: true,
  },
  reportDiagnostics: true,
});

assert.equal(
  (compiled.diagnostics ?? []).filter(
    d => d.category === ts.DiagnosticCategory.Error
  ).length,
  0
);

const NOW = 1800000000000;
const EXP = NOW / 1000 + 600;
const ADMIN_ID = 42;
const USERNAME = "synthetic-admin";
const TOKEN = "synthetic-admin-token";

type Payload = Record<string, unknown> | null;

type Options = {
  method?: string;
  token?: string | null;
  expectedId?: unknown;
  username?: string;
  payloads?: Payload[];
  rows?: unknown;
  verifyError?: Error;
  databaseError?: Error;
  duringQuery?: (
    controls: {
      requestAbort: AbortController;
      parentAbort: AbortController;
      env: Record<string, string>;
      setNow: (value: number) => void;
    }
  ) => void;
};

function payload(
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    userId: ADMIN_ID,
    username: USERNAME,
    isAdmin: true,
    exp: EXP,
    ...overrides,
  };
}

function account(
  overrides: Record<string, unknown> = {}
) {
  return {
    id: ADMIN_ID,
    username: USERNAME,
    active: 1,
    approved: 1,
    ...overrides,
  };
}

function harness(options: Options = {}) {
  let now = NOW;
  let verificationCalls = 0;

  const queries: {
    text: string;
    parameters: unknown[];
  }[] = [];

  const tokens: string[] = [];

  const requestAbort = new AbortController();
  const parentAbort = new AbortController();

  const env = {
    ADMIN_USERNAME: options.username ?? USERNAME,
  };

  const controls = {
    requestAbort,
    parentAbort,
    env,
    setNow(value: number) {
      now = value;
    },
  };

  const module = {
    exports: {} as Record<string, unknown>,
  };

  class SyntheticDate extends Date {
    static now() {
      return now;
    }
  }

  const allowedModules: Record<string, unknown> = {
    "server-only": {},

    "drizzle-orm": {
      sql(
        strings: TemplateStringsArray,
        ...parameters: unknown[]
      ) {
        return {
          text: strings.join("?"),
          parameters,
        };
      },
    },

    "@/lib/admin/admin-session-jwt": {
      async verifyNpcAdminJwt(token: string) {
        tokens.push(token);

        const index = verificationCalls++;

        if (options.verifyError) {
          throw options.verifyError;
        }

        if (options.payloads) {
          return options.payloads[
            Math.min(
              index,
              options.payloads.length - 1
            )
          ];
        }

        return payload();
      },
    },
  };

  runInNewContext(compiled.outputText, {
    module,
    exports: module.exports,
    Date: SyntheticDate,
    AbortSignal,
    AbortController,
    process: { env },

    require(name: string) {
      if (
        !Object.prototype.hasOwnProperty.call(
          allowedModules,
          name
        )
      ) {
        throw new Error(
          "Unexpected module: " + name
        );
      }

      return allowedModules[name];
    },

    fetch() {
      throw new Error(
        "Provider access forbidden in tests"
      );
    },
  });

  const transaction = {
    async execute(query: {
      text: string;
      parameters: unknown[];
    }) {
      queries.push(query);

      assert.match(query.text, /^\s*SELECT\b/i);

      assert.doesNotMatch(
        query.text,
        /\b(?:INSERT|DELETE|UPDATE\s+\w+|COMMIT|ROLLBACK)\b/i
      );

      options.duringQuery?.(controls);

      if (options.databaseError) {
        throw options.databaseError;
      }

      const rows =
        Object.prototype.hasOwnProperty.call(
          options,
          "rows"
        )
          ? options.rows
          : [account()];

      return [rows, []];
    },
  };

  const request = {
    method: options.method ?? "POST",
    signal: requestAbort.signal,

    cookies: {
      get(name: string) {
        assert.equal(name, "admin-token");

        if (options.token === null) {
          return undefined;
        }

        return {
          value: options.token ?? TOKEN,
        };
      },
    },
  };

  const run = module.exports
    .revalidateSkipperRecoveryAdministratorInTransaction as (
      transaction: unknown,
      request: unknown,
      administratorId: unknown,
      signal: AbortSignal
    ) => Promise<Record<string, unknown>>;

  return {
    queries,
    tokens,
    controls,

    get verificationCalls() {
      return verificationCalls;
    },

    run() {
      return run(
        transaction,
        request,
        Object.prototype.hasOwnProperty.call(
          options,
          "expectedId"
        )
          ? options.expectedId
          : ADMIN_ID,
        parentAbort.signal
      );
    },
  };
}

test("valid administrator receives restricted authorization", async () => {
  const h = harness();

  const result = await h.run();

  assert.equal(result.administratorId, ADMIN_ID);
  assert.equal(result.sessionExpiresAt, EXP);
  assert.equal(result.authorizationVerified, true);
  assert.equal(result.accountLockedInTransaction, true);
  assert.equal(result.mutationAuthorized, false);
  assert.equal(result.historicalAuthorizationVerified, false);
  assert.equal(result.ownershipReleaseAllowed, false);
  assert.equal(result.transmissionAllowed, false);
  assert.equal(result.automaticRetryAllowed, false);
  assert.equal(result.commitConfirmed, false);
  assert.equal(result.finalSessionRevalidationRequired, true);
  assert.equal(result.messagesSent, 0);

  assert.equal(h.verificationCalls, 2);
  assert.equal(h.queries.length, 1);
});

test("account query uses a parameterized locking read", async () => {
  const h = harness();

  await h.run();

  const query = h.queries[0];

  assert.match(query.text, /FROM marketplace_users/);
  assert.match(query.text, /WHERE id = \?/);
  assert.match(query.text, /isActive AS active/);
  assert.match(query.text, /isApproved AS approved/);
  assert.match(query.text, /LIMIT 2\s+FOR UPDATE/);
  assert.equal(query.parameters.length, 1);
  assert.equal(query.parameters[0], ADMIN_ID);
});

test("same administrator token is verified before and after locking", async () => {
  const h = harness();

  await h.run();

  assert.deepEqual(h.tokens, [TOKEN, TOKEN]);
});

test("native boolean account flags accepted", async () => {
  const h = harness({
    rows: [account({
      active: true,
      approved: true,
    })],
  });

  assert.equal(
    (await h.run()).authorizationVerified,
    true
  );
});

test("canonical numeric JWT identity accepted", async () => {
  const h = harness({
    payloads: [
      payload({ userId: "42" }),
    ],
  });

  assert.equal(
    (await h.run()).administratorId,
    ADMIN_ID
  );
});

for (const method of [
  "GET",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
  "post",
]) {
  test("reject request method " + method, async () => {
    const h = harness({ method });

    await assert.rejects(
      h.run(),
      /RECOVERY_ADMIN_TRANSACTION_INVALID/
    );

    assert.equal(h.verificationCalls, 0);
    assert.equal(h.queries.length, 0);
  });
}

for (const [index, expectedId] of [
  null,
  undefined,
  0,
  -1,
  1.5,
  NaN,
  Infinity,
  "42",
  true,
  2147483648,
  Number.MAX_SAFE_INTEGER,
].entries()) {
  test("reject invalid expected identity " + index, async () => {
    const h = harness({ expectedId });

    await assert.rejects(
      h.run(),
      /RECOVERY_ADMIN_TRANSACTION_INVALID/
    );

    assert.equal(h.verificationCalls, 0);
    assert.equal(h.queries.length, 0);
  });
}

for (const [index, token] of [
  null,
  "",
  "   ",
].entries()) {
  test("reject missing token " + index, async () => {
    const h = harness({ token });

    await assert.rejects(
      h.run(),
      /RECOVERY_ADMIN_SESSION_REQUIRED/
    );

    assert.equal(h.verificationCalls, 0);
    assert.equal(h.queries.length, 0);
  });
}

test("reject missing configured administrator", async () => {
  const h = harness({ username: "" });

  await assert.rejects(
    h.run(),
    /RECOVERY_ADMIN_SESSION_REQUIRED/
  );

  assert.equal(h.queries.length, 0);
});

for (const [index, invalidPayload] of [
  null,
  payload({ isAdmin: false }),
  payload({ isAdmin: 1 }),
  payload({ isAdmin: "true" }),
  payload({ isAdmin: undefined }),
].entries()) {
  test("reject invalid administrator claim " + index, async () => {
    const h = harness({
      payloads: [invalidPayload],
    });

    await assert.rejects(
      h.run(),
      /RECOVERY_ADMIN_SESSION_INVALID/
    );

    assert.equal(h.queries.length, 0);
  });
}

for (const [index, userId] of [
  43,
  0,
  -42,
  "042",
  "42\n",
  " 42",
  "42 ",
  "4.2e1",
  "42.0",
  true,
  null,
  undefined,
  2147483648,
].entries()) {
  test("reject mismatched JWT identity " + index, async () => {
    const h = harness({
      payloads: [payload({ userId })],
    });

    await assert.rejects(
      h.run(),
      /RECOVERY_ADMIN_SESSION_MISMATCH/
    );

    assert.equal(h.queries.length, 0);
  });
}

for (const [index, exp] of [
  undefined,
  null,
  "1800000600",
  NOW / 1000,
  NOW / 1000 - 1,
  Infinity,
  NaN,
  EXP + 0.5,
].entries()) {
  test("reject invalid expiration " + index, async () => {
    const h = harness({
      payloads: [payload({ exp })],
    });

    await assert.rejects(
      h.run(),
      /RECOVERY_ADMIN_SESSION_MISMATCH/
    );

    assert.equal(h.queries.length, 0);
  });
}

test("reject mismatched JWT username", async () => {
  const h = harness({
    payloads: [
      payload({ username: "different-admin" }),
    ],
  });

  await assert.rejects(
    h.run(),
    /RECOVERY_ADMIN_SESSION_MISMATCH/
  );

  assert.equal(h.queries.length, 0);
});

for (const [index, rows] of [
  [],
  [account(), account()],
  null,
  undefined,
  {},
  [null],
  [42],
].entries()) {
  test("reject unconfirmed account result " + index, async () => {
    const h = harness({ rows });

    await assert.rejects(
      h.run(),
      /RECOVERY_ADMIN_ACCOUNT_UNCONFIRMED/
    );

    assert.equal(h.queries.length, 1);
    assert.equal(h.verificationCalls, 1);
  });
}

for (const [index, overrides] of [
  { id: 43 },
  { id: "42" },
  { username: "different-admin" },
  { username: "SYNTHETIC-ADMIN" },
  { active: false },
  { active: 0 },
  { active: "1" },
  { active: null },
  { active: undefined },
  { approved: false },
  { approved: 0 },
  { approved: "1" },
  { approved: null },
  { approved: undefined },
].entries()) {
  test("reject unauthorized account state " + index, async () => {
    const h = harness({
      rows: [account(overrides)],
    });

    await assert.rejects(
      h.run(),
      /RECOVERY_ADMIN_ACCOUNT_NOT_AUTHORIZED/
    );

    assert.equal(h.queries.length, 1);
    assert.equal(h.verificationCalls, 1);
  });
}

test("reject session expiration during account lock", async () => {
  const h = harness({
    duringQuery({ setNow }) {
      setNow(EXP * 1000);
    },
  });

  await assert.rejects(
    h.run(),
    /RECOVERY_ADMIN_SESSION_MISMATCH/
  );

  assert.equal(h.verificationCalls, 2);
});

test("reject administrator configuration change during lock", async () => {
  const h = harness({
    duringQuery({ env }) {
      env.ADMIN_USERNAME = "replacement-admin";
    },
  });

  await assert.rejects(
    h.run(),
    /RECOVERY_ADMIN_SESSION_MISMATCH/
  );
});

test("reject token invalidated after account lock", async () => {
  const h = harness({
    payloads: [payload(), null],
  });

  await assert.rejects(
    h.run(),
    /RECOVERY_ADMIN_SESSION_INVALID/
  );

  assert.equal(h.verificationCalls, 2);
});

test("reject changed administrator identity after lock", async () => {
  const h = harness({
    payloads: [
      payload(),
      payload({ userId: 43 }),
    ],
  });

  await assert.rejects(
    h.run(),
    /RECOVERY_ADMIN_SESSION_MISMATCH/
  );
});

test("reject changed expiration after lock", async () => {
  const h = harness({
    payloads: [
      payload(),
      payload({ exp: EXP + 60 }),
    ],
  });

  await assert.rejects(
    h.run(),
    /RECOVERY_ADMIN_SESSION_CHANGED/
  );
});

test("propagate JWT verification failure", async () => {
  const error = new Error(
    "SYNTHETIC_JWT_FAILURE"
  );

  const h = harness({
    verifyError: error,
  });

  await assert.rejects(
    h.run(),
    /SYNTHETIC_JWT_FAILURE/
  );

  assert.equal(h.queries.length, 0);
});

test("propagate database locking failure", async () => {
  const h = harness({
    databaseError: new Error(
      "SYNTHETIC_DATABASE_FAILURE"
    ),
  });

  await assert.rejects(
    h.run(),
    /SYNTHETIC_DATABASE_FAILURE/
  );

  assert.equal(h.verificationCalls, 1);
});

test("pre-cancelled request performs no work", async () => {
  const h = harness();

  h.controls.requestAbort.abort(
    new Error("REQUEST_CANCELLED")
  );

  await assert.rejects(
    h.run(),
    /REQUEST_CANCELLED/
  );

  assert.equal(h.verificationCalls, 0);
  assert.equal(h.queries.length, 0);
});

test("pre-cancelled parent performs no work", async () => {
  const h = harness();

  h.controls.parentAbort.abort(
    new Error("PARENT_CANCELLED")
  );

  await assert.rejects(
    h.run(),
    /PARENT_CANCELLED/
  );

  assert.equal(h.verificationCalls, 0);
  assert.equal(h.queries.length, 0);
});

test("request cancellation during lock rejects authorization", async () => {
  const h = harness({
    duringQuery({ requestAbort }) {
      requestAbort.abort(
        new Error("REQUEST_LOCK_CANCELLED")
      );
    },
  });

  await assert.rejects(
    h.run(),
    /REQUEST_LOCK_CANCELLED/
  );

  assert.equal(h.verificationCalls, 1);
});

test("parent cancellation during lock rejects authorization", async () => {
  const h = harness({
    duringQuery({ parentAbort }) {
      parentAbort.abort(
        new Error("PARENT_LOCK_CANCELLED")
      );
    },
  });

  await assert.rejects(
    h.run(),
    /PARENT_LOCK_CANCELLED/
  );

  assert.equal(h.verificationCalls, 1);
});
