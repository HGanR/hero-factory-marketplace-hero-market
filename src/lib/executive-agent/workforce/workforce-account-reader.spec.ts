import assert from "node:assert/strict";
import { test } from "node:test";

import {
  queryWorkforceAccountEligibility,
  readWorkforceAccountEligibility,
  WORKFORCE_ACCOUNT_QUERY,
  type WorkforceAccountQueryPort,
} from "./workforce-account-reader";

function fixture(rows: unknown) {
  const calls: Array<{
    sql: string;
    parameters: [number];
  }> = [];

  const connection: WorkforceAccountQueryPort = {
    async execute(sql, parameters) {
      calls.push({ sql, parameters });

      return [rows, []] as const;
    },
  };

  return { connection, calls };
}

const valid = {
  id: 42,
  isActive: 1,
  isApproved: 1,
};

test("restricted identity query has exact projection", () => {
  assert.equal(
    WORKFORCE_ACCOUNT_QUERY,
    [
      "SELECT id, isActive, isApproved",
      "FROM skipper_workforce_identity",
      "WHERE id = ?",
      "LIMIT 2",
    ].join("\n")
  );
});

test("eligible account retrieved with bound identity", async () => {
  const { connection, calls } = fixture([valid]);

  const result =
    await queryWorkforceAccountEligibility(
      connection,
      42
    );

  assert.deepEqual(result, {
    eligible: true,
    adminUserId: 42,
  });

  assert.deepEqual(calls, [{
    sql: WORKFORCE_ACCOUNT_QUERY,
    parameters: [42],
  }]);
});

for (const identity of [
  null,
  undefined,
  0,
  -1,
  1.5,
  "42",
  "42 OR 1=1",
  "42; DROP TABLE marketplace_users",
  {},
  true,
  2147483648,
]) {
  test(
    `invalid identity never reaches SQL: ${String(identity)}`,
    async () => {
      const { connection, calls } = fixture([valid]);

      assert.deepEqual(
        await queryWorkforceAccountEligibility(
          connection,
          identity
        ),
        {
          eligible: false,
          reason: "invalid-authenticated-identity",
        }
      );

      assert.equal(calls.length, 0);
    }
  );
}

const cases = [
  {
    name: "missing account",
    rows: [],
    reason: "account-not-found",
  },
  {
    name: "different account",
    rows: [{ ...valid, id: 43 }],
    reason: "account-identity-mismatch",
  },
  {
    name: "inactive account",
    rows: [{ ...valid, isActive: 0 }],
    reason: "account-inactive",
  },
  {
    name: "unapproved account",
    rows: [{ ...valid, isApproved: 0 }],
    reason: "account-unapproved",
  },
  {
    name: "duplicate account",
    rows: [valid, valid],
    reason: "invalid-account-record",
  },
  {
    name: "unexpected account fields",
    rows: [{ ...valid, email: "unexpected" }],
    reason: "invalid-account-record",
  },
  {
    name: "malformed query response",
    rows: null,
    reason: "invalid-account-record",
  },
];

for (const entry of cases) {
  test(`${entry.name} denied`, async () => {
    const { connection, calls } =
      fixture(entry.rows);

    assert.deepEqual(
      await queryWorkforceAccountEligibility(
        connection,
        42
      ),
      {
        eligible: false,
        reason: entry.reason,
      }
    );

    assert.equal(calls.length, 1);
  });
}

test("query failure propagates for connection destruction", async () => {
  const connection: WorkforceAccountQueryPort = {
    async execute() {
      throw new Error("simulated driver failure");
    },
  };

  await assert.rejects(
    queryWorkforceAccountEligibility(
      connection,
      42
    ),
    {
      message: "simulated driver failure",
    }
  );
});

test("stalled account lookup reaches deadline", async () => {
  const connection: WorkforceAccountQueryPort = {
    async execute() {
      return new Promise<never>(() => {});
    },
  };

  await assert.rejects(
    queryWorkforceAccountEligibility(
      connection,
      42
    ),
    {
      message:
        "Workforce database verification timed out.",
    }
  );
});

test("public reader rejects invalid identity", async () => {
  assert.deepEqual(
    await readWorkforceAccountEligibility(null),
    {
      eligible: false,
      reason: "invalid-authenticated-identity",
    }
  );
});

test("public reader rejects production environment", async () => {
  const previous = process.env.VERCEL_ENV;

  try {
    process.env.VERCEL_ENV = "production";

    assert.deepEqual(
      await readWorkforceAccountEligibility(42),
      {
        eligible: false,
        reason: "identity-source-unavailable",
      }
    );
  } finally {
    if (previous === undefined) {
      delete process.env.VERCEL_ENV;
    } else {
      process.env.VERCEL_ENV = previous;
    }
  }
});

test("public reader denies missing dedicated configuration", async () => {
  const previousEnv = process.env.VERCEL_ENV;
  const previousUrl =
    process.env.SKIPPER_WORKFORCE_DATABASE_URL;

  try {
    process.env.VERCEL_ENV = "development";

    delete process.env.SKIPPER_WORKFORCE_DATABASE_URL;

    assert.deepEqual(
      await readWorkforceAccountEligibility(42),
      {
        eligible: false,
        reason: "identity-source-unavailable",
      }
    );
  } finally {
    if (previousEnv === undefined) {
      delete process.env.VERCEL_ENV;
    } else {
      process.env.VERCEL_ENV = previousEnv;
    }

    if (previousUrl === undefined) {
      delete process.env.SKIPPER_WORKFORCE_DATABASE_URL;
    } else {
      process.env.SKIPPER_WORKFORCE_DATABASE_URL =
        previousUrl;
    }
  }
});
