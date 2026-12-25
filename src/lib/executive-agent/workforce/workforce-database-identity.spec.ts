import assert from "node:assert/strict";
import { test } from "node:test";

import {
  verifyWorkforceDatabaseIdentity,
  WORKFORCE_DATABASE_ACCOUNT,
} from "./workforce-database-identity";

const identity = [{
  db: "skipper_validation",
  account: WORKFORCE_DATABASE_ACCOUNT,
}];

const tls = [{
  Variable_name: "Ssl_cipher",
  Value: "TLS_AES_256_GCM_SHA384",
}];

test("verified workforce identity accepted", () => {
  assert.deepEqual(
    verifyWorkforceDatabaseIdentity(identity, tls),
    {
      database: "skipper_validation",
      account: WORKFORCE_DATABASE_ACCOUNT,
      tlsVerified: true,
    }
  );
});

test("verified identity is immutable", () => {
  assert.equal(
    Object.isFrozen(
      verifyWorkforceDatabaseIdentity(identity, tls)
    ),
    true
  );
});

const invalidIdentities: unknown[] = [
  undefined,
  null,
  {},
  [],
  [null],
  [[]],
  [{}],
  [identity[0], identity[0]],
  [{ ...identity[0], db: "hero-market" }],
  [{ ...identity[0], db: "test" }],
  [{ ...identity[0], db: "SKIPPER_VALIDATION" }],
  [{ ...identity[0], db: null }],
  [{ ...identity[0], account: null }],
  [{ ...identity[0], account: "root@%" }],
  [{
    ...identity[0],
    account: "3NgLFcqZxAxMK2Q.skipper_wf@%",
  }],
  [{
    ...identity[0],
    account: "3NgLFcqZxAxMK2Q.skipper_wf2@localhost",
  }],
  [{
    ...identity[0],
    account: WORKFORCE_DATABASE_ACCOUNT + " ",
  }],
];

for (const [index, value] of invalidIdentities.entries()) {
  test(`invalid database identity rejected: ${index}`, () => {
    assert.throws(
      () => verifyWorkforceDatabaseIdentity(value, tls),
      {
        message:
          "Workforce database identity verification failed.",
      }
    );
  });
}

const invalidTls: unknown[] = [
  undefined,
  null,
  {},
  [],
  [null],
  [[]],
  [{}],
  [tls[0], tls[0]],
  [{ ...tls[0], Value: "" }],
  [{ ...tls[0], Value: " " }],
  [{ ...tls[0], Value: null }],
  [{ ...tls[0], Value: 123 }],
  [{ ...tls[0], Value: "x".repeat(129) }],
  [{ ...tls[0], Value: "TLS\nINVALID" }],
  [{ ...tls[0], Variable_name: "Other_status" }],
];

for (const [index, value] of invalidTls.entries()) {
  test(`invalid TLS status rejected: ${index}`, () => {
    assert.throws(
      () => verifyWorkforceDatabaseIdentity(identity, value),
      {
        message:
          "Workforce database identity verification failed.",
      }
    );
  });
}

test("verification failure does not disclose raw identity", () => {
  assert.throws(
    () => verifyWorkforceDatabaseIdentity(
      [{
        db: "private_database_marker",
        account: "private_account_marker",
      }],
      tls
    ),
    error => {
      assert.ok(error instanceof Error);
      assert.equal(
        error.message.includes("private_database_marker"),
        false
      );
      assert.equal(
        error.message.includes("private_account_marker"),
        false
      );
      return true;
    }
  );
});

test("verification does not confer operational authority", () => {
  const result = verifyWorkforceDatabaseIdentity(
    identity,
    tls
  );

  assert.equal("operationalAuthority" in result, false);
  assert.equal("activationApprovalId" in result, false);
  assert.equal("password" in result, false);
});
