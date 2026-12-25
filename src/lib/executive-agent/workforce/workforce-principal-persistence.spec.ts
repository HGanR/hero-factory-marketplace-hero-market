import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";

import {
  WORKFORCE_PRINCIPAL_CAS_QUERY,
  prepareWorkforcePrincipalPersistence,
  classifyPrincipalPersistenceResult,
} from "./workforce-principal-persistence";

function fixture(
  status = "active",
  revision = 7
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

for (const [status, action, nextStatus] of [
  ["active", "suspend", "suspended"],
  ["suspended", "reactivate", "active"],
  ["active", "revoke", "revoked"],
  ["suspended", "revoke", "revoked"],
  ["active", "invalidate-tokens", "active"],
  ["suspended", "invalidate-tokens", "suspended"],
]) {
  test(
    `exact persistence contract: ${status} ${action}`,
    () => {
      const f = fixture(status);

      const result =
        prepareWorkforcePrincipalPersistence(
          f.record,
          f.request(action)
        );

      assert.deepEqual(result, {
        prepared: true,
        sql: WORKFORCE_PRINCIPAL_CAS_QUERY,
        parameters: [
          nextStatus,
          f.record.principalId,
          1,
          "skipper_validation",
          status,
          7,
          nextStatus,
        ],
        expectedAffectedRows: 1,
        nextRevision: 8,
        nextStatus,
        administrativeAuthorizationRequired: true,
        operationalAuthority: false,
      });
    }
  );
}

test("persistence targets isolated registry only", () => {
  assert.match(
    WORKFORCE_PRINCIPAL_CAS_QUERY,
    /^UPDATE skipper_validation\.skipper_workforce_principals/
  );
});

test("revision increment is atomic in SQL", () => {
  assert.match(
    WORKFORCE_PRINCIPAL_CAS_QUERY,
    /revision = revision \+ 1/
  );
});

for (const field of [
  "principalId",
  "adminUserId",
  "environment",
  "status",
  "revision",
]) {
  test(`CAS includes previous ${field}`, () => {
    const where =
      WORKFORCE_PRINCIPAL_CAS_QUERY.split("WHERE")[1];

    assert.match(
      where,
      new RegExp(`${field} = \\?`)
    );
  });
}

test("terminal revocation protected in SQL", () => {
  assert.match(
    WORKFORCE_PRINCIPAL_CAS_QUERY,
    /AND status <> 'revoked'/
  );
});

test("revision overflow protected in SQL", () => {
  assert.match(
    WORKFORCE_PRINCIPAL_CAS_QUERY,
    /AND revision < 4294967295/
  );
});

test("final revision reserved for revocation in SQL", () => {
  assert.match(
    WORKFORCE_PRINCIPAL_CAS_QUERY,
    /revision < 4294967294\s+OR \? = 'revoked'/
  );
});

test("exact parameter count", () => {
  assert.equal(
    WORKFORCE_PRINCIPAL_CAS_QUERY.match(/\?/g)?.length,
    7
  );
});

test("persistence plan and parameters immutable", () => {
  const f = fixture();

  const result =
    prepareWorkforcePrincipalPersistence(
      f.record,
      f.request("suspend")
    );

  assert.equal(result.prepared, true);

  if (result.prepared) {
    assert.equal(Object.isFrozen(result), true);
    assert.equal(
      Object.isFrozen(result.parameters),
      true
    );
  }
});

for (const action of [
  "suspend",
  "reactivate",
  "revoke",
  "invalidate-tokens",
]) {
  test(`revoked principal cannot prepare ${action}`, () => {
    const f = fixture("revoked");

    assert.deepEqual(
      prepareWorkforcePrincipalPersistence(
        f.record,
        f.request(action)
      ),
      {
        prepared: false,
        reason: "principal-transition-denied",
      }
    );
  });
}

test("stale request cannot prepare persistence", () => {
  const f = fixture();

  assert.deepEqual(
    prepareWorkforcePrincipalPersistence(
      f.record,
      {
        ...f.request("suspend"),
        expectedRevision: 6,
      }
    ),
    {
      prepared: false,
      reason: "principal-transition-denied",
    }
  );
});

test("account substitution cannot prepare persistence", () => {
  const f = fixture();

  assert.equal(
    prepareWorkforcePrincipalPersistence(
      f.record,
      {
        ...f.request("suspend"),
        adminUserId: 2,
      }
    ).prepared,
    false
  );
});

test("exhausted revision cannot prepare persistence", () => {
  const f = fixture("active", 4294967295);

  assert.equal(
    prepareWorkforcePrincipalPersistence(
      f.record,
      f.request("revoke")
    ).prepared,
    false
  );
});

test("nonterminal transition cannot consume final revision", () => {
  const f = fixture("active", 4294967294);

  assert.equal(
    prepareWorkforcePrincipalPersistence(
      f.record,
      f.request("suspend")
    ).prepared,
    false
  );
});

test("terminal revocation may consume final revision", () => {
  const f = fixture("active", 4294967294);

  const result =
    prepareWorkforcePrincipalPersistence(
      f.record,
      f.request("revoke")
    );

  assert.equal(result.prepared, true);

  if (result.prepared) {
    assert.equal(
      result.nextRevision,
      4294967295
    );

    assert.equal(result.nextStatus, "revoked");
  }
});

test("exactly one affected row classified", () => {
  assert.equal(
    classifyPrincipalPersistenceResult(1),
    "single-row-updated"
  );
});

test("zero affected rows classified as conflict", () => {
  assert.equal(
    classifyPrincipalPersistenceResult(0),
    "revision-conflict"
  );
});

for (const value of [
  2,
  -1,
  1.5,
  "1",
  null,
  undefined,
  true,
  {},
  NaN,
  Infinity,
]) {
  test(
    `unexpected persistence result: ${String(value)}`,
    () => {
      assert.equal(
        classifyPrincipalPersistenceResult(value),
        "unexpected-write-result"
      );
    }
  );
}
