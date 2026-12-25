import assert from "node:assert/strict";
import { test } from "node:test";

import {
  evaluateWorkforceAdminAuthority,
} from "./workforce-admin-authority";

import type {
  WorkforceAccountReadResult,
} from "./workforce-account-reader";

function fixture(
  identity: unknown,
  eligibility: WorkforceAccountReadResult
) {
  const events: string[] = [];
  const ids: number[] = [];

  const dependencies = {
    async authenticate() {
      events.push("authenticate");
      return identity;
    },
    async readEligibility(adminUserId: number) {
      events.push("eligibility");
      ids.push(adminUserId);
      return eligibility;
    },
  };

  return { dependencies, events, ids };
}

const eligible = {
  eligible: true,
  adminUserId: 42,
} as const;

test("authenticated eligible administrator accepted", async () => {
  const { dependencies, events, ids } =
    fixture(42, eligible);

  const result =
    await evaluateWorkforceAdminAuthority(
      dependencies
    );

  assert.deepEqual(result, {
    authorized: true,
    adminUserId: 42,
    scope: "workforce-request",
    operationalAuthority: false,
  });

  assert.deepEqual(events, [
    "authenticate",
    "eligibility",
  ]);

  assert.deepEqual(ids, [42]);
  assert.equal(Object.isFrozen(result), true);
});

for (const identity of [
  null,
  undefined,
  0,
  -1,
  1.5,
  NaN,
  Infinity,
  "42",
  true,
  {},
  2147483648,
]) {
  test(
    `invalid authentication denied: ${String(identity)}`,
    async () => {
      const { dependencies, events, ids } =
        fixture(identity, eligible);

      assert.deepEqual(
        await evaluateWorkforceAdminAuthority(
          dependencies
        ),
        {
          authorized: false,
          reason:
            "administrator-authentication-required",
        }
      );

      assert.deepEqual(events, ["authenticate"]);
      assert.equal(ids.length, 0);
    }
  );
}

for (const reason of [
  "invalid-authenticated-identity",
  "account-not-found",
  "invalid-account-record",
  "account-identity-mismatch",
  "account-inactive",
  "account-unapproved",
] as const) {
  test(`ineligible administrator denied: ${reason}`, async () => {
    const { dependencies } = fixture(42, {
      eligible: false,
      reason,
    });

    assert.deepEqual(
      await evaluateWorkforceAdminAuthority(
        dependencies
      ),
      {
        authorized: false,
        reason: "administrator-account-ineligible",
      }
    );
  });
}

test("identity source unavailable fails closed", async () => {
  const { dependencies } = fixture(42, {
    eligible: false,
    reason: "identity-source-unavailable",
  });

  assert.deepEqual(
    await evaluateWorkforceAdminAuthority(
      dependencies
    ),
    {
      authorized: false,
      reason:
        "administrator-verification-unavailable",
    }
  );
});

test("eligible result for another identity denied", async () => {
  const { dependencies } = fixture(42, {
    eligible: true,
    adminUserId: 43,
  });

  assert.deepEqual(
    await evaluateWorkforceAdminAuthority(
      dependencies
    ),
    {
      authorized: false,
      reason: "administrator-account-ineligible",
    }
  );
});

test("authentication exception prevents account lookup", async () => {
  let reads = 0;

  const result =
    await evaluateWorkforceAdminAuthority({
      async authenticate() {
        throw new Error("internal authentication failure");
      },
      async readEligibility() {
        reads++;
        return eligible;
      },
    });

  assert.deepEqual(result, {
    authorized: false,
    reason: "administrator-verification-unavailable",
  });

  assert.equal(reads, 0);
});

test("account reader exception is sanitized", async () => {
  const result =
    await evaluateWorkforceAdminAuthority({
      async authenticate() {
        return 42;
      },
      async readEligibility() {
        throw new Error("internal database failure");
      },
    });

  assert.deepEqual(result, {
    authorized: false,
    reason: "administrator-verification-unavailable",
  });
});

test("request eligibility never grants operational authority", async () => {
  const { dependencies } = fixture(42, eligible);

  const result =
    await evaluateWorkforceAdminAuthority(
      dependencies
    );

  assert.deepEqual(
    Object.keys(result).sort(),
    [
      "adminUserId",
      "authorized",
      "operationalAuthority",
      "scope",
    ]
  );

  assert.equal(result.authorized, true);

  if (result.authorized) {
    assert.equal(result.operationalAuthority, false);
    assert.equal(result.scope, "workforce-request");
  }
});
