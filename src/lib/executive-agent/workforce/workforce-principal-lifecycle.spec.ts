import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";

import {
  planWorkforcePrincipalTransition,
} from "./workforce-principal-lifecycle";

function fixture(
  status = "active",
  revision = 1
) {
  const record = {
    principalId: randomUUID(),
    adminUserId: 1,
    environment: "skipper_validation",
    status,
    revision,
  };

  function request(action: string) {
    return {
      principalId: record.principalId,
      adminUserId: record.adminUserId,
      expectedRevision: record.revision,
      action,
    };
  }

  return { record, request };
}

const allowed = [
  ["active", "suspend", "suspended"],
  ["suspended", "reactivate", "active"],
  ["active", "revoke", "revoked"],
  ["suspended", "revoke", "revoked"],
  ["active", "invalidate-tokens", "active"],
  ["suspended", "invalidate-tokens", "suspended"],
];

for (const [status, action, nextStatus] of allowed) {
  test(
    `${status}: ${action} advances revision`,
    () => {
      const f = fixture(status, 7);

      const result =
        planWorkforcePrincipalTransition(
          f.record,
          f.request(action)
        );

      assert.deepEqual(result, {
        eligible: true,
        previous: f.record,
        next: {
          ...f.record,
          status: nextStatus,
          revision: 8,
        },
        persistenceRequired: true,
        operationalAuthority: false,
      });

      assert.equal(f.record.revision, 7);
      assert.equal(f.record.status, status);
    }
  );
}

for (const [status, action] of [
  ["active", "reactivate"],
  ["suspended", "suspend"],
]) {
  test(`${status}: ${action} denied`, () => {
    const f = fixture(status);

    assert.deepEqual(
      planWorkforcePrincipalTransition(
        f.record,
        f.request(action)
      ),
      {
        eligible: false,
        reason: "principal-transition-not-permitted",
      }
    );
  });
}

for (const action of [
  "suspend",
  "reactivate",
  "revoke",
  "invalidate-tokens",
]) {
  test(`revoked principal: ${action} denied`, () => {
    const f = fixture("revoked");

    assert.deepEqual(
      planWorkforcePrincipalTransition(
        f.record,
        f.request(action)
      ),
      {
        eligible: false,
        reason: "principal-terminally-revoked",
      }
    );
  });
}

for (const revision of [1, 3]) {
  test(`incorrect expected revision ${revision}`, () => {
    const f = fixture("active", 2);

    assert.deepEqual(
      planWorkforcePrincipalTransition(
        f.record,
        {
          ...f.request("suspend"),
          expectedRevision: revision,
        }
      ),
      {
        eligible: false,
        reason: "principal-revision-mismatch",
      }
    );
  });
}

test("principal substitution denied", () => {
  const f = fixture();

  assert.deepEqual(
    planWorkforcePrincipalTransition(
      f.record,
      {
        ...f.request("suspend"),
        principalId: randomUUID(),
      }
    ),
    {
      eligible: false,
      reason: "principal-identity-mismatch",
    }
  );
});

test("account substitution denied", () => {
  const f = fixture();

  assert.deepEqual(
    planWorkforcePrincipalTransition(
      f.record,
      {
        ...f.request("suspend"),
        adminUserId: 2,
      }
    ),
    {
      eligible: false,
      reason: "principal-account-mismatch",
    }
  );
});

for (const action of [
  "suspend",
  "revoke",
  "invalidate-tokens",
]) {
  test(`revision overflow denied: ${action}`, () => {
    const f = fixture("active", 4294967295);

    assert.deepEqual(
      planWorkforcePrincipalTransition(
        f.record,
        f.request(action)
      ),
      {
        eligible: false,
        reason: "principal-revision-exhausted",
      }
    );
  });
}

test("final revision reserved for revocation", () => {
  const f = fixture("active", 4294967294);

  for (const action of [
    "suspend",
    "invalidate-tokens",
  ]) {
    assert.deepEqual(
      planWorkforcePrincipalTransition(
        f.record,
        f.request(action)
      ),
      {
        eligible: false,
        reason: "principal-revision-exhausted",
      }
    );
  }

  const result =
    planWorkforcePrincipalTransition(
      f.record,
      f.request("revoke")
    );

  assert.equal(result.eligible, true);

  if (result.eligible) {
    assert.equal(result.next.status, "revoked");
    assert.equal(
      result.next.revision,
      4294967295
    );
  }
});

for (const override of [
  { expectedRevision: 0 },
  { expectedRevision: -1 },
  { expectedRevision: 1.5 },
  { expectedRevision: "1" },
  { expectedRevision: 4294967296 },
  { action: "activate" },
  { action: "delete" },
  { adminUserId: "1" },
  { operationalAuthority: true },
  { nextRevision: 99 },
]) {
  test(
    `malformed transition: ${JSON.stringify(override)}`,
    () => {
      const f = fixture();

      assert.deepEqual(
        planWorkforcePrincipalTransition(
          f.record,
          {
            ...f.request("suspend"),
            ...override,
          }
        ),
        {
          eligible: false,
          reason: "invalid-transition-request",
        }
      );
    }
  );
}

for (const override of [
  { status: "unknown" },
  { revision: 0 },
  { revision: 4294967296 },
  { environment: "hero-market" },
  { adminUserId: 0 },
]) {
  test(
    `malformed principal: ${JSON.stringify(override)}`,
    () => {
      const f = fixture();

      assert.deepEqual(
        planWorkforcePrincipalTransition(
          { ...f.record, ...override },
          f.request("suspend")
        ),
        {
          eligible: false,
          reason: "invalid-principal-record",
        }
      );
    }
  );
}

test("transition plan is immutable", () => {
  const f = fixture();

  const result =
    planWorkforcePrincipalTransition(
      f.record,
      f.request("suspend")
    );

  assert.equal(result.eligible, true);

  if (result.eligible) {
    assert.equal(Object.isFrozen(result), true);
    assert.equal(
      Object.isFrozen(result.previous),
      true
    );
    assert.equal(
      Object.isFrozen(result.next),
      true
    );
  }
});

test("suspension and reactivation advance twice", () => {
  const f = fixture();

  const suspended =
    planWorkforcePrincipalTransition(
      f.record,
      f.request("suspend")
    );

  if (!suspended.eligible) {
    throw new Error("Suspension denied.");
  }

  const reactivated =
    planWorkforcePrincipalTransition(
      suspended.next,
      {
        ...f.request("reactivate"),
        expectedRevision: 2,
      }
    );

  assert.equal(reactivated.eligible, true);

  if (reactivated.eligible) {
    assert.equal(reactivated.next.status, "active");
    assert.equal(reactivated.next.revision, 3);
    assert.equal(
      reactivated.operationalAuthority,
      false
    );
  }
});
