import assert from "node:assert/strict";
import { test } from "node:test";

import {
  evaluateWorkforceAccountEligibility,
} from "./workforce-account-eligibility";

const valid = {
  id: 42,
  isActive: 1,
  isApproved: 1,
};

test("active approved exact account is eligible", () => {
  assert.deepEqual(
    evaluateWorkforceAccountEligibility(42, [valid]),
    {
      eligible: true,
      adminUserId: 42,
    }
  );
});

test("boolean database values accepted", () => {
  assert.deepEqual(
    evaluateWorkforceAccountEligibility(42, [{
      id: 42,
      isActive: true,
      isApproved: true,
    }]),
    {
      eligible: true,
      adminUserId: 42,
    }
  );
});

for (const id of [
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
]) {
  test(`invalid authenticated identity: ${String(id)}`, () => {
    assert.deepEqual(
      evaluateWorkforceAccountEligibility(id, [valid]),
      {
        eligible: false,
        reason: "invalid-authenticated-identity",
      }
    );
  });
}

test("missing account denied", () => {
  assert.deepEqual(
    evaluateWorkforceAccountEligibility(42, []),
    {
      eligible: false,
      reason: "account-not-found",
    }
  );
});

test("different account identity denied", () => {
  assert.deepEqual(
    evaluateWorkforceAccountEligibility(42, [{
      ...valid,
      id: 43,
    }]),
    {
      eligible: false,
      reason: "account-identity-mismatch",
    }
  );
});

for (const value of [0, false]) {
  test(`inactive account denied: ${value}`, () => {
    assert.deepEqual(
      evaluateWorkforceAccountEligibility(42, [{
        ...valid,
        isActive: value,
      }]),
      {
        eligible: false,
        reason: "account-inactive",
      }
    );
  });

  test(`unapproved account denied: ${value}`, () => {
    assert.deepEqual(
      evaluateWorkforceAccountEligibility(42, [{
        ...valid,
        isApproved: value,
      }]),
      {
        eligible: false,
        reason: "account-unapproved",
      }
    );
  });
}

const malformed: unknown[] = [
  null,
  undefined,
  {},
  "invalid",
  [null],
  [[]],
  [valid, valid],
  [{ ...valid, id: "42" }],
  [{ ...valid, id: 0 }],
  [{ ...valid, isActive: "1" }],
  [{ ...valid, isApproved: "true" }],
  [{ ...valid, isActive: 2 }],
  [{ ...valid, isApproved: -1 }],
  [{ ...valid, isActive: null }],
  [{ ...valid, isApproved: undefined }],
  [{ id: 42, isActive: 1 }],
  [{ ...valid, email: "unexpected" }],
  [{ ...valid, passwordHash: "unexpected" }],
  [{ ...valid, isAdmin: true }],
];

for (const [index, rows] of malformed.entries()) {
  test(`malformed account response ${index + 1} denied`, () => {
    assert.deepEqual(
      evaluateWorkforceAccountEligibility(42, rows),
      {
        eligible: false,
        reason: "invalid-account-record",
      }
    );
  });
}

test("successful result is immutable", () => {
  const result =
    evaluateWorkforceAccountEligibility(42, [valid]);

  assert.equal(result.eligible, true);
  assert.equal(Object.isFrozen(result), true);
});

test("eligibility does not grant execution authority", () => {
  const result =
    evaluateWorkforceAccountEligibility(42, [valid]);

  assert.deepEqual(
    Object.keys(result).sort(),
    ["adminUserId", "eligible"]
  );
});
