const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const { createHash } = require("node:crypto");

const filename = path.resolve(
  __dirname,
  "../../src/lib/executive-agent/",
  "skipper-campaign-recovery-projection.ts"
);

const source = fs.readFileSync(filename, "utf8");

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
    strict: true,
  },
}).outputText;

const loaded = { exports: {} };

vm.runInThisContext(
  "(function(require,module,exports){" +
    compiled + "\n})",
  { filename }
)(
  name => {
    if (name === "server-only") return {};
    if (name === "node:crypto") return require(name);

    throw new Error(
      "Forbidden projection dependency: " + name
    );
  },
  loaded,
  loaded.exports
);

const {
  normalizeCampaignRecoveryProjection: normalize,
  createCampaignRecoveryEvidenceDigest: digest,
} = loaded.exports;

const CAMPAIGN =
  "11111111-1111-4111-8111-111111111111";

const GENERATION =
  "22222222-2222-4222-8222-222222222222";

const CLAIM =
  "33333333-3333-4333-8333-333333333333";

const AUDIT =
  "44444444-4444-4444-8444-444444444444";

function reservation(memberId = 7) {
  return "skipper-" + createHash("sha256")
    .update(JSON.stringify([memberId, "initial"]))
    .digest("hex");
}

function evidence(overrides = {}) {
  return {
    campaignRequestId: CAMPAIGN,
    authorityGeneration: GENERATION,
    registrationClaimId: CLAIM,
    reservationId: reservation(),
    memberId: 7,
    originalAdministratorId: 1,
    recipientEmail: "member@example.com",
    approvalId: "standing-" + CLAIM,
    requestFingerprint: "a".repeat(64),
    auditId: AUDIT,
    claimedAt: "2026-12-25T12:00:00.000000Z",
    reviewedAt: "2026-12-25T12:05:00.000000Z",
    selectedAt: "2026-12-25T11:00:00.000000Z",
    boundAt: "2026-12-25T11:00:00.000000Z",
    snapshotCompletedAt:
      "2026-12-25T11:30:00.000000Z",
    sentAt: "2026-12-25T12:01:00.000000Z",
    gmailMessageId: "message_123",
    gmailThreadId: "thread_123",
    queueStatus: "review",
    authorizationMode: "campaign_registration",
    notificationStatus: "SENT",
    purpose: "initial_outreach",
    reconciliationRequired: false,
    fingerprintVersion: 2,
    campaignMetadataVersion: 1,
    ...overrides,
  };
}

function rejected(input) {
  assert.throws(
    () => normalize(input),
    /INVALID_CAMPAIGN_RECOVERY_PROJECTION/
  );

  assert.throws(
    () => digest(input),
    /INVALID_CAMPAIGN_RECOVERY_PROJECTION/
  );
}

test("valid projection contains exactly 25 fields", () => {
  const result = normalize(evidence());

  assert.equal(Object.keys(result).length, 25);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.getPrototypeOf(result), null);
});

test("valid digest is lowercase SHA-256", () => {
  assert.match(digest(evidence()), /^[a-f0-9]{64}$/);
});

test("canonical digest matches independent calculation", () => {
  const expected = createHash("sha256")
    .update(JSON.stringify({
      domain: "SKIPPER_CAMPAIGN_RECOVERY_EVIDENCE",
      evidenceProjectionVersion: 1,
      policyVersion: 1,
      evidence: evidence(),
    }), "utf8")
    .digest("hex");

  assert.equal(digest(evidence()), expected);
});

test("digest remains deterministic", () => {
  const expected = digest(evidence());

  for (let i = 0; i < 100; i++) {
    assert.equal(digest(evidence()), expected);
  }
});

test("property insertion order cannot change digest", () => {
  const reordered = Object.fromEntries(
    Object.entries(evidence()).reverse()
  );

  assert.equal(
    digest(reordered),
    digest(evidence())
  );
});

test("frozen input accepted", () => {
  assert.equal(
    digest(Object.freeze(evidence())),
    digest(evidence())
  );
});

test("null prototype input accepted", () => {
  assert.equal(
    digest(Object.assign(
      Object.create(null),
      evidence()
    )),
    digest(evidence())
  );
});

test("normalized evidence cannot be changed by caller", () => {
  const input = evidence();
  const normalized = normalize(input);
  const original = digest(normalized);

  input.memberId = 999;
  input.gmailMessageId = "substituted";
  input.recipientEmail = "other@example.com";

  assert.equal(normalized.memberId, 7);
  assert.equal(
    normalized.gmailMessageId,
    "message_123"
  );

  assert.equal(digest(normalized), original);
});

for (const input of [
  null, undefined, false, true,
  42, "", [], {}, new Date(),
]) {
  test(
    "invalid projection type: " + String(input),
    () => rejected(input)
  );
}

for (const key of Object.keys(evidence())) {
  test("missing field: " + key, () => {
    const input = evidence();
    delete input[key];

    rejected(input);
  });

  test("accessor rejected: " + key, () => {
    const input = evidence();

    Object.defineProperty(input, key, {
      enumerable: true,
      get() {
        throw new Error("ACCESSOR_INVOKED");
      },
    });

    rejected(input);
  });

  test("non-enumerable field rejected: " + key, () => {
    const input = evidence();

    Object.defineProperty(input, key, {
      enumerable: false,
    });

    rejected(input);
  });
}

for (const key of [
  "metadata",
  "messageBody",
  "accessToken",
  "refreshToken",
  "credentials",
  "rawResponse",
  "unexpected",
]) {
  test("unrestricted field rejected: " + key, () => {
    rejected(evidence({ [key]: "synthetic-value" }));
  });
}

test("symbol property rejected", () => {
  const input = evidence();
  input[Symbol("unexpected")] = true;

  rejected(input);
});

test("inherited projection rejected", () => {
  rejected(Object.create(evidence()));
});

for (const key of [
  "campaignRequestId",
  "authorityGeneration",
  "registrationClaimId",
  "auditId",
]) {
  for (const value of [
    null,
    42,
    "",
    "invalid",
    CAMPAIGN + "\n",
    "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA",
    "11111111-1111-1111-8111-111111111111",
    "11111111-1111-4111-7111-111111111111",
  ]) {
    test(
      "invalid UUID: " + key + " " + String(value),
      () => rejected(evidence({ [key]: value }))
    );
  }
}

for (const overrides of [
  { campaignRequestId: GENERATION },
  { campaignRequestId: CLAIM },
  { authorityGeneration: CLAIM },
]) {
  test(
    "duplicate historical identity: " +
      JSON.stringify(overrides),
    () => rejected(evidence(overrides))
  );
}

for (const key of [
  "memberId",
  "originalAdministratorId",
]) {
  for (const value of [
    0, -1, 1.5, NaN, Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    "7", null, true,
  ]) {
    test(
      "invalid integer: " + key + " " + String(value),
      () => rejected(evidence({ [key]: value }))
    );
  }
}

test("administrator maximum enforced", () => {
  rejected(evidence({
    originalAdministratorId: 2147483648,
  }));

  assert.equal(
    normalize(evidence({
      originalAdministratorId: 2147483647,
    })).originalAdministratorId,
    2147483647
  );
});

for (const value of [
  null, 42, "", "invalid",
  reservation(8),
  reservation().toUpperCase(),
  reservation() + "\n",
]) {
  test(
    "invalid reservation: " + String(value),
    () => rejected(evidence({
      reservationId: value,
    }))
  );
}

for (const value of [
  null, 42, "", "invalid",
  "standing-" + CAMPAIGN,
  "standing-" + CLAIM + "\n",
]) {
  test(
    "invalid approval: " + String(value),
    () => rejected(evidence({
      approvalId: value,
    }))
  );
}

for (const value of [
  null, 42, "", "invalid",
  "MEMBER@example.com",
  " member@example.com",
  "member@example.com ",
  "member\n@example.com",
  "member\x00@example.com",
  "member@@example.com",
  "@example.com",
  "member@",
  "a".repeat(254) + "@example.com",
]) {
  test(
    "invalid recipient: " + String(value),
    () => rejected(evidence({
      recipientEmail: value,
    }))
  );
}

for (const value of [
  null, 42, "",
  "a".repeat(63),
  "a".repeat(65),
  "A".repeat(64),
  "g".repeat(64),
  "a".repeat(64) + "\n",
]) {
  test(
    "invalid fingerprint: " + String(value),
    () => rejected(evidence({
      requestFingerprint: value,
    }))
  );
}

const timeFields = [
  "claimedAt",
  "reviewedAt",
  "selectedAt",
  "boundAt",
  "snapshotCompletedAt",
  "sentAt",
];

for (const key of timeFields) {
  for (const value of [
    null,
    42,
    "",
    "2026-12-25",
    "2026-12-25T12:00:00Z",
    "2026-12-25T12:00:00.000Z",
    "2026-12-25T12:00:00.000000+00:00",
    "2026-02-30T12:00:00.000000Z",
    "2026-13-01T12:00:00.000000Z",
    "2026-12-25T24:00:00.000000Z",
    "2026-12-25T12:60:00.000000Z",
    "2026-12-25T12:00:60.000000Z",
    "0999-12-25T12:00:00.000000Z",
    "2026-12-25T12:00:00.000000Z\n",
  ]) {
    test(
      "invalid timestamp: " + key + " " + String(value),
      () => rejected(evidence({ [key]: value }))
    );
  }
}

for (const overrides of [
  {
    reviewedAt: "2026-12-25T11:59:59.999999Z",
  },
  {
    selectedAt: "2026-12-25T11:30:00.000001Z",
  },
  {
    snapshotCompletedAt:
      "2026-12-25T12:00:00.000001Z",
  },
  {
    boundAt: "2026-12-25T12:00:00.000001Z",
  },
  {
    sentAt: "2026-12-25T11:59:59.999999Z",
  },
]) {
  test(
    "invalid chronology: " +
      JSON.stringify(overrides),
    () => rejected(evidence(overrides))
  );
}

test("equal chronological boundaries accepted", () => {
  const time = "2026-12-25T12:00:00.000000Z";

  const input = evidence(
    Object.fromEntries(
      timeFields.map(key => [key, time])
    )
  );

  assert.match(digest(input), /^[a-f0-9]{64}$/);
});

for (const key of [
  "gmailMessageId",
  "gmailThreadId",
]) {
  for (const value of [
    null, 42, "", "a b",
    "message\n",
    "message/",
    "message@example.com",
    "a".repeat(192),
  ]) {
    test(
      "invalid provider identity: " +
        key + " " + String(value),
      () => rejected(evidence({ [key]: value }))
    );
  }

  test("provider identity length boundary: " + key, () => {
    assert.match(
      digest(evidence({
        [key]: "a".repeat(191),
      })),
      /^[a-f0-9]{64}$/
    );
  });
}

for (const [key, values] of [
  ["queueStatus", [
    "processing", "queued", "sent", null,
  ]],
  ["authorizationMode", [
    "standing_registration", "manual", null,
  ]],
  ["notificationStatus", [
    "PENDING", "FAILED", "sent", null,
  ]],
  ["purpose", [
    "reply", "follow_up", null,
  ]],
  ["reconciliationRequired", [
    true, "false", 0, null,
  ]],
  ["fingerprintVersion", [
    1, 4, "2", null,
  ]],
  ["campaignMetadataVersion", [
    0, 2, "1", null,
  ]],
]) {
  for (const value of values) {
    test(
      "invalid classification: " +
        key + " " + String(value),
      () => rejected(evidence({ [key]: value }))
    );
  }
}

for (const overrides of [
  {
    campaignRequestId:
      "55555555-5555-4555-8555-555555555555",
  },
  {
    authorityGeneration:
      "55555555-5555-4555-8555-555555555555",
  },
  {
    registrationClaimId:
      "55555555-5555-4555-8555-555555555555",
    approvalId:
      "standing-55555555-5555-4555-8555-555555555555",
  },
  {
    memberId: 8,
    reservationId: reservation(8),
  },
  { originalAdministratorId: 2 },
  { recipientEmail: "other@example.com" },
  { requestFingerprint: "b".repeat(64) },
  {
    auditId:
      "55555555-5555-4555-8555-555555555555",
  },
  {
    claimedAt: "2026-12-25T12:00:00.000001Z",
  },
  {
    reviewedAt: "2026-12-25T12:05:00.000001Z",
  },
  {
    selectedAt: "2026-12-25T11:00:00.000001Z",
  },
  {
    boundAt: "2026-12-25T11:00:00.000001Z",
  },
  {
    snapshotCompletedAt:
      "2026-12-25T11:30:00.000001Z",
  },
  {
    sentAt: "2026-12-25T12:01:00.000001Z",
  },
  { gmailMessageId: "message_456" },
  { gmailThreadId: "thread_456" },
]) {
  test(
    "valid evidence substitution changes digest: " +
      Object.keys(overrides).join(","),
    () => {
      assert.notEqual(
        digest(evidence(overrides)),
        digest(evidence())
      );
    }
  );
}

test("campaign digest domain is separate", () => {
  const legacyDomain = createHash("sha256")
    .update(JSON.stringify({
      domain: "SKIPPER_COMMERCIAL_RECOVERY_EVIDENCE",
      evidenceProjectionVersion: 1,
      policyVersion: 1,
      evidence: evidence(),
    }), "utf8")
    .digest("hex");

  assert.notEqual(
    digest(evidence()),
    legacyDomain
  );
});

test("projection has no independent execution capability",
() => {
  for (const prohibited of [
    "transaction.execute(",
    "withSkipperCommercialDb(",
    "createConnection(",
    "fetch(",
    "sendEmail(",
    "sendMail(",
    ".commit(",
    ".rollback(",
    "process.env",
  ]) {
    assert.ok(
      !source.includes(prohibited),
      prohibited
    );
  }
});

test("V3 confirmed-send recovery uses a separate fingerprint version in the existing evidence digest", () => {
  const v2 = evidence();
  const v3 = evidence({ fingerprintVersion: 3 });
  assert.equal(normalize(v3).fingerprintVersion, 3);
  assert.notEqual(digest(v3), digest(v2));
});
