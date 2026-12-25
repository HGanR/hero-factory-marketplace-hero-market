import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";

import {
  evaluateWorkforcePrincipalBinding,
} from "./workforce-principal-binding";

function fixture() {
  const principalId = randomUUID();
  const now = Math.floor(Date.now() / 1000);

  const identity = {
    verified: true,
    principalId,
    adminUserId: 1,
    tokenId: randomUUID(),
    principalRevision: 1,
    issuedAt: now,
    expiresAt: now + 300,
    operationalAuthority: false,
  };

  const record = {
    principalId,
    adminUserId: 1,
    environment: "skipper_validation",
    status: "active",
    revision: 1,
  };

  return { identity, record };
}

test("exact active principal binding accepted", () => {
  const { identity, record } = fixture();

  const result =
    evaluateWorkforcePrincipalBinding(
      identity,
      [record]
    );

  assert.deepEqual(result, {
    bound: true,
    principalId: record.principalId,
    adminUserId: 1,
    revision: 1,
    scope: "workforce-request",
    operationalAuthority: false,
  });

  assert.equal(Object.isFrozen(result), true);
});

test("missing principal denied", () => {
  const { identity } = fixture();

  assert.deepEqual(
    evaluateWorkforcePrincipalBinding(
      identity, []
    ),
    {
      bound: false,
      reason: "principal-not-found",
    }
  );
});

test("duplicate principal records denied", () => {
  const { identity, record } = fixture();

  assert.deepEqual(
    evaluateWorkforcePrincipalBinding(
      identity, [record, record]
    ),
    {
      bound: false,
      reason: "invalid-principal-record",
    }
  );
});

test("same account ID with different principal denied", () => {
  const { identity, record } = fixture();

  assert.deepEqual(
    evaluateWorkforcePrincipalBinding(
      identity,
      [{ ...record, principalId: randomUUID() }]
    ),
    {
      bound: false,
      reason: "principal-identity-mismatch",
    }
  );
});

test("same principal with different account ID denied", () => {
  const { identity, record } = fixture();

  assert.deepEqual(
    evaluateWorkforcePrincipalBinding(
      identity,
      [{ ...record, adminUserId: 2 }]
    ),
    {
      bound: false,
      reason: "principal-account-mismatch",
    }
  );
});

for (const status of ["suspended", "revoked"]) {
  test(`${status} principal denied`, () => {
    const { identity, record } = fixture();

    assert.deepEqual(
      evaluateWorkforcePrincipalBinding(
        identity,
        [{ ...record, status }]
      ),
      {
        bound: false,
        reason: "principal-inactive",
      }
    );
  });
}

const invalidRecords = [
  { environment: "hero-market" },
  { environment: "production" },
  { environment: undefined },
  { status: "unknown" },
  { status: undefined },
  { revision: 0 },
  { revision: -1 },
  { revision: 1.5 },
  { revision: 4294967296 },
  { adminUserId: "1" },
  { adminUserId: 0 },
  { adminUserId: 2147483648 },
  { principalId: "1" },
  { principalId: undefined },
  { operationalAuthority: true },
  { isAdmin: true },
];

invalidRecords.forEach((patch, index) => {
  test(`invalid registry record ${index + 1}`, () => {
    const { identity, record } = fixture();

    assert.deepEqual(
      evaluateWorkforcePrincipalBinding(
        identity,
        [{ ...record, ...patch }]
      ),
      {
        bound: false,
        reason: "invalid-principal-record",
      }
    );
  });
});

const invalidIdentities = [
  { verified: false },
  { verified: undefined },
  { adminUserId: "1" },
  { adminUserId: 0 },
  { principalId: "invalid" },
  { tokenId: "invalid" },
  { operationalAuthority: true },
  { operationalAuthority: undefined },
  { isAdmin: true },
  { scope: "workforce-execution" },
  { issuedAt: 0 },
  { expiresAt: 0 },
];

invalidIdentities.forEach((patch, index) => {
  test(`invalid verified identity ${index + 1}`, () => {
    const { identity, record } = fixture();

    assert.deepEqual(
      evaluateWorkforcePrincipalBinding(
        { ...identity, ...patch },
        [record]
      ),
      {
        bound: false,
        reason: "invalid-verified-identity",
      }
    );
  });
});

test("expired identity denied at binding boundary", () => {
  const { identity, record } = fixture();
  const now = Math.floor(Date.now() / 1000);

  assert.deepEqual(
    evaluateWorkforcePrincipalBinding(
      {
        ...identity,
        issuedAt: now - 100,
        expiresAt: now - 1,
      },
      [record]
    ),
    {
      bound: false,
      reason: "invalid-verified-identity",
    }
  );
});

test("future identity denied", () => {
  const { identity, record } = fixture();
  const now = Math.floor(Date.now() / 1000);

  assert.deepEqual(
    evaluateWorkforcePrincipalBinding(
      {
        ...identity,
        issuedAt: now + 60,
        expiresAt: now + 120,
      },
      [record]
    ),
    {
      bound: false,
      reason: "invalid-verified-identity",
    }
  );
});

test("excessive token lifetime denied", () => {
  const { identity, record } = fixture();

  assert.deepEqual(
    evaluateWorkforcePrincipalBinding(
      {
        ...identity,
        expiresAt: identity.issuedAt + 301,
      },
      [record]
    ),
    {
      bound: false,
      reason: "invalid-verified-identity",
    }
  );
});

test("identical principal and token IDs denied", () => {
  const { identity, record } = fixture();

  assert.deepEqual(
    evaluateWorkforcePrincipalBinding(
      {
        ...identity,
        tokenId: identity.principalId,
      },
      [record]
    ),
    {
      bound: false,
      reason: "invalid-verified-identity",
    }
  );
});

for (const records of [
  null,
  undefined,
  {},
  "invalid",
  [null],
  [{}],
]) {
  test(`malformed registry response: ${String(records)}`, () => {
    const { identity } = fixture();

    assert.deepEqual(
      evaluateWorkforcePrincipalBinding(
        identity, records
      ),
      {
        bound: false,
        reason: "invalid-principal-record",
      }
    );
  });
}

test("registry revision preserved", () => {
  const { identity, record } = fixture();

  const result =
    evaluateWorkforcePrincipalBinding(
      { ...identity, principalRevision: 7 },
      [{ ...record, revision: 7 }]
    );

  assert.equal(result.bound, true);

  if (result.bound) {
    assert.equal(result.revision, 7);
    assert.equal(result.operationalAuthority, false);
  }
});
