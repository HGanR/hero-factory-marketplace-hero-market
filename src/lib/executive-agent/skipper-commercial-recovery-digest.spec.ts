import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";

import {
  createSkipperRecoveryEvidenceDigest as digest,
  type RecoveryDigestTarget,
} from "./skipper-commercial-recovery-digest";

const CLAIM =
  "11111111-1111-4111-8111-111111111111";

const OTHER_CLAIM =
  "22222222-2222-4222-8222-222222222222";

const TARGET: RecoveryDigestTarget = {
  operation: "registration_reconciliation",
  targetId: "42",
  claimId: CLAIM,
};

const REPLY: RecoveryDigestTarget = {
  operation: "incoming_reply_review",
  targetId: "a".repeat(64),
  claimId: CLAIM,
};

const SCHEDULER: RecoveryDigestTarget = {
  operation: "scheduler_ownership_review",
  targetId: CLAIM,
  claimId: null,
};

const EVIDENCE = {
  queueStatus: "review",
  reservationStatus: "SENT",
  historicalAuthorizationVerified: false,
  memberId: 42,
};

function rejectTarget(target: unknown) {
  assert.throws(
    () => digest(
      target as RecoveryDigestTarget,
      EVIDENCE
    ),
    /INVALID_RECOVERY_DIGEST_EVIDENCE/
  );
}

function rejectEvidence(evidence: unknown) {
  assert.throws(
    () => digest(TARGET, evidence),
    /INVALID_RECOVERY_DIGEST_EVIDENCE/
  );
}

test("digest has canonical SHA-256 format", () => {
  assert.match(
    digest(TARGET, EVIDENCE),
    /^[a-f0-9]{64}$/
  );
});

test("digest matches independent canonical fixture", () => {
  const canonical =
    '{"claimId":"' + CLAIM +
    '","domain":"SKIPPER_COMMERCIAL_RECOVERY_EVIDENCE"' +
    ',"evidence":{"value":42}' +
    ',"operation":"registration_reconciliation"' +
    ',"policyVersion":1,"targetId":"42"}';

  const expected = createHash("sha256")
    .update(canonical, "utf8")
    .digest("hex");

  assert.equal(
    digest(TARGET, { value: 42 }),
    expected
  );
});

test("identical evidence produces identical digest", () => {
  assert.equal(
    digest(TARGET, EVIDENCE),
    digest(TARGET, { ...EVIDENCE })
  );
});

test("object insertion order does not affect digest", () => {
  assert.equal(
    digest(TARGET, { alpha: 1, beta: 2 }),
    digest(TARGET, { beta: 2, alpha: 1 })
  );
});

test("nested object ordering is canonical", () => {
  assert.equal(
    digest(TARGET, { nested: { a: 1, b: 2 } }),
    digest(TARGET, { nested: { b: 2, a: 1 } })
  );
});

test("array ordering remains significant", () => {
  assert.notEqual(
    digest(TARGET, { values: [1, 2] }),
    digest(TARGET, { values: [2, 1] })
  );
});

test("target identity remains significant", () => {
  assert.notEqual(
    digest(TARGET, EVIDENCE),
    digest(
      { ...TARGET, targetId: "43" },
      EVIDENCE
    )
  );
});

test("claim identity remains significant", () => {
  assert.notEqual(
    digest(TARGET, EVIDENCE),
    digest(
      { ...TARGET, claimId: OTHER_CLAIM },
      EVIDENCE
    )
  );
});

test("recovery operations have distinct digests", () => {
  const results = [
    digest(TARGET, EVIDENCE),
    digest(REPLY, EVIDENCE),
    digest(SCHEDULER, EVIDENCE),
  ];

  assert.equal(new Set(results).size, 3);
});

test("incoming reply target identity is bound", () => {
  assert.notEqual(
    digest(REPLY, EVIDENCE),
    digest(
      { ...REPLY, targetId: "b".repeat(64) },
      EVIDENCE
    )
  );
});

test("scheduler execution identity is bound", () => {
  assert.notEqual(
    digest(SCHEDULER, EVIDENCE),
    digest(
      { ...SCHEDULER, targetId: OTHER_CLAIM },
      EVIDENCE
    )
  );
});

test("every evidence field affects the digest", () => {
  const baseline = digest(TARGET, EVIDENCE);

  for (const changed of [
    { queueStatus: "processing" },
    { reservationStatus: "PENDING" },
    { historicalAuthorizationVerified: true },
    { memberId: 43 },
  ]) {
    assert.notEqual(
      baseline,
      digest(TARGET, {
        ...EVIDENCE,
        ...changed,
      })
    );
  }
});

test("primitive types remain distinguishable", () => {
  const results = [
    null,
    false,
    true,
    0,
    1,
    "",
    "0",
    "1",
    "null",
    "false",
    [],
    {},
  ].map(value => digest(TARGET, { value }));

  assert.equal(
    new Set(results).size,
    results.length
  );
});

test("escaped string boundaries cannot merge fields", () => {
  assert.notEqual(
    digest(TARGET, { value: 'a","other":"b' }),
    digest(TARGET, { value: "a", other: "b" })
  );
});

test("shared references serialize as ordinary values", () => {
  const shared = { value: 42 };

  assert.equal(
    digest(TARGET, {
      first: shared,
      second: shared,
    }),
    digest(TARGET, {
      first: { value: 42 },
      second: { value: 42 },
    })
  );
});

test("null-prototype evidence is canonical", () => {
  const evidence = Object.assign(
    Object.create(null),
    { value: 42 }
  );

  assert.equal(
    digest(TARGET, evidence),
    digest(TARGET, { value: 42 })
  );
});

const invalidTargets: [string, unknown][] = [
  ["null", null],
  ["undefined", undefined],
  ["array", []],
  ["empty", {}],
  ["extra property", { ...TARGET, extra: true }],
  ["unknown operation", {
    ...TARGET, operation: "send",
  }],
  ["numeric target", { ...TARGET, targetId: 42 }],
  ["zero member", { ...TARGET, targetId: "0" }],
  ["negative member", { ...TARGET, targetId: "-1" }],
  ["leading zero", { ...TARGET, targetId: "042" }],
  ["fractional member", { ...TARGET, targetId: "1.5" }],
  ["scientific notation", { ...TARGET, targetId: "1e2" }],
  ["unsafe member", {
    ...TARGET, targetId: "9007199254740992",
  }],
  ["whitespace member", { ...TARGET, targetId: " 42" }],
  ["missing claim", { ...TARGET, claimId: null }],
  ["invalid claim", { ...TARGET, claimId: "invalid" }],
  ["uppercase claim", {
    ...TARGET,
    claimId: "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA",
  }],
  ["wrong UUID version", {
    ...TARGET,
    claimId: "11111111-1111-1111-8111-111111111111",
  }],
  ["wrong UUID variant", {
    ...TARGET,
    claimId: "11111111-1111-4111-1111-111111111111",
  }],
  ["short incoming identity", {
    ...REPLY, targetId: "a".repeat(63),
  }],
  ["uppercase incoming identity", {
    ...REPLY, targetId: "A".repeat(64),
  }],
  ["invalid incoming identity", {
    ...REPLY, targetId: "g".repeat(64),
  }],
  ["scheduler claim supplied", {
    ...SCHEDULER, claimId: CLAIM,
  }],
  ["invalid scheduler identity", {
    ...SCHEDULER, targetId: "invalid",
  }],
  ["unexpected target prototype",
    Object.assign(Object.create({ inherited: true }), TARGET)],
  ["symbol target property", {
    ...TARGET, [Symbol("hidden")]: true,
  }],
];

for (const [name, target] of invalidTargets) {
  test("rejects target: " + name, () => {
    rejectTarget(target);
  });
}

test("target getter is rejected without execution", () => {
  let executed = false;

  const target = { ...TARGET };

  Object.defineProperty(target, "targetId", {
    enumerable: true,
    get() {
      executed = true;
      return "42";
    },
  });

  rejectTarget(target);
  assert.equal(executed, false);
});

test("hidden target property is rejected", () => {
  const target = { ...TARGET };

  Object.defineProperty(target, "hidden", {
    value: true,
    enumerable: false,
  });

  rejectTarget(target);
});

const invalidEvidence: [string, unknown][] = [
  ["null root", null],
  ["undefined root", undefined],
  ["array root", []],
  ["empty root", {}],
  ["string root", "value"],
  ["numeric root", 42],
  ["undefined value", { value: undefined }],
  ["NaN", { value: NaN }],
  ["positive infinity", { value: Infinity }],
  ["negative infinity", { value: -Infinity }],
  ["negative zero", { value: -0 }],
  ["fraction", { value: 0.5 }],
  ["unsafe integer", {
    value: Number.MAX_SAFE_INTEGER + 1,
  }],
  ["bigint", { value: BigInt(42) }],
  ["function", { value: () => 42 }],
  ["symbol", { value: Symbol("value") }],
  ["date", { value: new Date(0) }],
  ["map", { value: new Map() }],
  ["set", { value: new Set() }],
  ["buffer", { value: Buffer.from("synthetic") }],
  ["typed array", { value: new Uint8Array([1]) }],
  ["regular expression", { value: /value/ }],
  ["class instance", { value: new (class {})() }],
  ["sparse array", { value: Array(3) }],
  ["undefined array value", { value: [undefined] }],
  ["symbol property", {
    value: 42, [Symbol("hidden")]: true,
  }],
  ["invalid key", { "invalid-key": 42 }],
  ["constructor key", { constructor: 42 }],
  ["prototype key", { prototype: 42 }],
  ["prototype pollution key",
    JSON.parse('{"__proto__":{"value":42}}')],
  ["oversized key", { ["a".repeat(81)]: 42 }],
  ["oversized string", { value: "x".repeat(65537) }],
  ["oversized UTF-8 string", {
    value: "é".repeat(32769),
  }],
  ["oversized array", {
    value: Array(513).fill(1),
  }],
  ["excessive total nodes", {
    first: Array(300).fill(1),
    second: Array(300).fill(1),
  }],
  ["excessive aggregate bytes", {
    first: "x".repeat(65536),
    second: "x".repeat(65536),
    third: "x".repeat(65536),
    fourth: "x".repeat(65536),
  }],
];

for (const [name, evidence] of invalidEvidence) {
  test("rejects evidence: " + name, () => {
    rejectEvidence(evidence);
  });
}

test("circular object is rejected", () => {
  const evidence: Record<string, unknown> = {};

  evidence.self = evidence;

  rejectEvidence(evidence);
});

test("circular array is rejected", () => {
  const values: unknown[] = [];

  values.push(values);

  rejectEvidence({ values });
});

test("excessive nesting is rejected", () => {
  let nested: unknown = 42;

  for (let index = 0; index < 20; index++) {
    nested = { nested };
  }

  rejectEvidence({ nested });
});

test("evidence getter never executes", () => {
  let executed = false;

  const evidence = {};

  Object.defineProperty(evidence, "value", {
    enumerable: true,
    get() {
      executed = true;
      return 42;
    },
  });

  rejectEvidence(evidence);
  assert.equal(executed, false);
});

test("nested getter never executes", () => {
  let executed = false;

  const nested = {};

  Object.defineProperty(nested, "value", {
    enumerable: true,
    get() {
      executed = true;
      return 42;
    },
  });

  rejectEvidence({ nested });
  assert.equal(executed, false);
});

test("array accessor never executes", () => {
  let executed = false;

  const values = [42];

  Object.defineProperty(values, "0", {
    enumerable: true,
    get() {
      executed = true;
      return 42;
    },
  });

  rejectEvidence({ values });
  assert.equal(executed, false);
});

test("non-enumerable evidence is rejected", () => {
  const evidence = { value: 42 };

  Object.defineProperty(evidence, "hidden", {
    enumerable: false,
    value: true,
  });

  rejectEvidence(evidence);
});

test("array extra properties are rejected", () => {
  const values = Object.assign(
    [42],
    { extra: true }
  );

  rejectEvidence({ values });
});

test("valid maximum safe integer is accepted", () => {
  assert.match(
    digest(TARGET, {
      value: Number.MAX_SAFE_INTEGER,
    }),
    /^[a-f0-9]{64}$/
  );
});

test("valid maximum string size is accepted", () => {
  assert.match(
    digest(TARGET, {
      value: "x".repeat(65536),
    }),
    /^[a-f0-9]{64}$/
  );
});

test("valid Unicode strings remain distinguishable", () => {
  assert.notEqual(
    digest(TARGET, { value: "\u00e9" }),
    digest(TARGET, { value: "e\u0301" })
  );
});

test("digest does not mutate supplied evidence", () => {
  const evidence = Object.freeze({
    nested: Object.freeze({ value: 42 }),
  });

  const before = JSON.stringify(evidence);

  digest(Object.freeze({ ...TARGET }), evidence);

  assert.equal(JSON.stringify(evidence), before);
});
