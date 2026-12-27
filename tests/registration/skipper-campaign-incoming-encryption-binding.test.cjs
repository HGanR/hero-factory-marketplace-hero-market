const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const crypto = require("node:crypto");

const ROOT = path.resolve(
  __dirname,
  "../../src/lib/executive-agent"
);

// Isolated synthetic key. Never read the production key.
const env = {
  SKIPPER_CORRESPONDENCE_ENCRYPTION_KEY:
    crypto.randomBytes(32).toString("hex"),
};

const cache = new Map();

function load(name) {
  if (cache.has(name)) {
    return cache.get(name);
  }

  const filename = path.join(ROOT, name + ".ts");

  const compiled = ts.transpileModule(
    fs.readFileSync(filename, "utf8"),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
      reportDiagnostics: true,
    }
  );

  const errors = (compiled.diagnostics ?? []).filter(
    item =>
      item.category === ts.DiagnosticCategory.Error
  );

  assert.equal(errors.length, 0);

  const module = { exports: {} };

  const sandbox = {
    module,
    exports: module.exports,
    Buffer,
    process: { env },
    require(id) {
      if (id === "server-only") return {};

      if (id === "node:crypto") return crypto;

      if (id === "drizzle-orm") {
        return {
          sql() {
            throw new Error(
              "Unexpected database operation"
            );
          },
        };
      }

      if (
        id === "./skipper-incoming-message-ownership"
      ) {
        return load(
          "skipper-incoming-message-ownership"
        );
      }

      throw new Error(
        "Unexpected dependency: " + id
      );
    },
  };

  vm.runInNewContext(
    compiled.outputText,
    sandbox,
    { filename }
  );

  cache.set(name, module.exports);

  return module.exports;
}

const {
  deriveSkipperCampaignIncomingId,
} = load("skipper-incoming-message-ownership");

const {
  normalizeSkipperCampaignIncomingBinding: normalize,
  deriveSkipperCampaignIncomingEncryptionBinding: derive,
} = load(
  "skipper-campaign-incoming-encryption-binding"
);

const {
  encryptSkipperCorrespondence: encrypt,
  decryptSkipperCorrespondence: decrypt,
} = load("skipper-correspondence-encryption");

const MAILBOX = "a".repeat(64);

const REQUEST =
  "11111111-1111-4111-8111-111111111111";

const GENERATION =
  "22222222-2222-4222-8222-222222222222";

const RUN =
  "33333333-3333-4333-8333-333333333333";

const ATTEMPT =
  "44444444-4444-4444-8444-444444444444";

const OTHER =
  "55555555-5555-4555-8555-555555555555";

const PLAINTEXT = JSON.stringify({
  subject: "Synthetic campaign response",
  bodyText: "This is isolated test correspondence.",
});

function fixture(overrides = {}) {
  return {
    id: deriveSkipperCampaignIncomingId(
      MAILBOX,
      "IncomingMessage001"
    ),
    mailboxKey: MAILBOX,
    agentId: "skipper-test-agent",
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    incomingRunId: RUN,
    outboundReservationId:
      "skipper-" + "b".repeat(64),
    registrationAttemptId: ATTEMPT,
    authorizedBy: 17,
    memberId: 42,
    providerMessageId: "IncomingMessage001",
    providerThreadId: "CampaignThread001",
    originalProviderMessageId: "OutboundMessage001",
    receivedAtMs: 1800000002000,
    providerAcceptedAtMs: 1800000001000,
    ...overrides,
  };
}

test("valid binding is immutable", () => {
  const input = fixture();
  const result = normalize(input);

  assert.ok(result);
  assert.ok(Object.isFrozen(result));

  for (const key of Object.keys(input)) {
    assert.equal(result[key], input[key]);
  }
});

test("binding is independent of input property order", () => {
  const input = fixture();

  const reversed = Object.fromEntries(
    Object.entries(input).reverse()
  );

  assert.equal(derive(input), derive(reversed));
});

test("binding uses the expected versioned domain", () => {
  const input = fixture();

  const digest = crypto.createHash("sha256")
    .update(JSON.stringify([
      "skipper-campaign-incoming-encryption-binding-v1",
      ...Object.values(input),
    ]))
    .digest("hex");

  assert.equal(
    derive(input),
    "campaign-incoming-v1:" + digest
  );
});

test("actual AES-GCM encryption round trip", () => {
  const context = derive(fixture());
  const encrypted = encrypt(PLAINTEXT, context);

  assert.match(encrypted, /^v1\./);

  assert.equal(
    decrypt(encrypted, context),
    PLAINTEXT
  );

  assert.ok(!encrypted.includes(PLAINTEXT));
});

test("repeated encryption uses different nonces", () => {
  const context = derive(fixture());

  const first = encrypt(PLAINTEXT, context);
  const second = encrypt(PLAINTEXT, context);

  assert.notEqual(first, second);

  assert.equal(decrypt(first, context), PLAINTEXT);
  assert.equal(decrypt(second, context), PLAINTEXT);
});

test("legacy record ID cannot decrypt campaign content", () => {
  const input = fixture();

  const encrypted = encrypt(
    PLAINTEXT,
    derive(input)
  );

  assert.throws(() =>
    decrypt(encrypted, input.id)
  );
});

test("invalid deterministic record ID is rejected", () => {
  const input = fixture({
    id: "c".repeat(64),
  });

  assert.equal(normalize(input), null);

  assert.throws(
    () => derive(input),
    /INVALID_CAMPAIGN_INCOMING_ENCRYPTION_BINDING/
  );
});

const substitutions = [
  ["agentId", "different-agent"],
  ["campaignRequestId", OTHER],
  ["authorityGeneration", OTHER],
  ["incomingRunId", OTHER],
  ["registrationAttemptId", OTHER],
  ["outboundReservationId", "skipper-" + "d".repeat(64)],
  ["authorizedBy", 18],
  ["memberId", 43],
  ["providerThreadId", "DifferentThread"],
  ["originalProviderMessageId", "DifferentOutbound"],
  ["receivedAtMs", 1800000003000],
  ["providerAcceptedAtMs", 1800000000500],
];

for (const [field, value] of substitutions) {
  test(`ciphertext rejects substituted ${field}`, () => {
    const original = fixture();
    const changed = fixture({ [field]: value });

    assert.ok(normalize(changed));

    const originalContext = derive(original);
    const changedContext = derive(changed);

    assert.notEqual(
      originalContext,
      changedContext
    );

    const encrypted = encrypt(
      PLAINTEXT,
      originalContext
    );

    assert.throws(() =>
      decrypt(encrypted, changedContext)
    );
  });
}

test("mailbox substitution with valid new record ID fails", () => {
  const mailboxKey = "e".repeat(64);

  const changed = fixture({
    mailboxKey,
    id: deriveSkipperCampaignIncomingId(
      mailboxKey,
      "IncomingMessage001"
    ),
  });

  assert.ok(normalize(changed));

  const encrypted = encrypt(
    PLAINTEXT,
    derive(fixture())
  );

  assert.throws(() =>
    decrypt(encrypted, derive(changed))
  );
});

test("message substitution with valid new record ID fails", () => {
  const providerMessageId = "DifferentIncomingMessage";

  const changed = fixture({
    providerMessageId,
    id: deriveSkipperCampaignIncomingId(
      MAILBOX,
      providerMessageId
    ),
  });

  assert.ok(normalize(changed));

  const encrypted = encrypt(
    PLAINTEXT,
    derive(fixture())
  );

  assert.throws(() =>
    decrypt(encrypted, derive(changed))
  );
});

for (const field of Object.keys(fixture())) {
  test(`missing binding field rejected: ${field}`, () => {
    const input = fixture();

    delete input[field];

    assert.equal(normalize(input), null);
  });
}

for (const [field, value] of [
  ["mailboxKey", "invalid"],
  ["agentId", ""],
  ["campaignRequestId", "invalid"],
  ["authorityGeneration", REQUEST],
  ["incomingRunId", GENERATION],
  ["registrationAttemptId", RUN],
  ["outboundReservationId", "invalid"],
  ["authorizedBy", 0],
  ["authorizedBy", 2147483648],
  ["memberId", -1],
  ["memberId", "42"],
  ["memberId", 1.5],
  ["memberId", Number.MAX_SAFE_INTEGER + 1],
  ["providerMessageId", ""],
  ["providerThreadId", "invalid thread"],
  ["originalProviderMessageId", "IncomingMessage001"],
  ["receivedAtMs", 1800000001000],
  ["receivedAtMs", 1800000000000],
  ["providerAcceptedAtMs", 0],
  ["providerAcceptedAtMs", NaN],
]) {
  test(`invalid binding value rejected: ${field} ${value}`, () => {
    assert.equal(
      normalize(fixture({ [field]: value })),
      null
    );
  });
}

test("unexpected property is rejected", () => {
  assert.equal(
    normalize(fixture({
      replyAuthorized: true,
    })),
    null
  );
});

test("symbol property is rejected", () => {
  const input = fixture();

  input[Symbol("unexpected")] = true;

  assert.equal(normalize(input), null);
});

test("accessor is rejected without invoking it", () => {
  const input = fixture();

  let called = false;

  Object.defineProperty(input, "memberId", {
    enumerable: true,
    get() {
      called = true;
      return 42;
    },
  });

  assert.equal(normalize(input), null);
  assert.equal(called, false);
});

test("nonenumerable metadata is rejected", () => {
  const input = fixture();

  Object.defineProperty(input, "memberId", {
    enumerable: false,
  });

  assert.equal(normalize(input), null);
});

test("normalized binding is detached from mutable input", () => {
  const input = fixture();
  const result = normalize(input);

  const context = derive(result);

  input.memberId = 999;

  assert.equal(result.memberId, 42);
  assert.equal(derive(result), context);
});

test("modified authentication tag prevents decryption", () => {
  const context = derive(fixture());

  const parts = encrypt(
    PLAINTEXT,
    context
  ).split(".");

  const tag = Buffer.from(
    parts[2],
    "base64url"
  );

  tag[0] ^= 1;

  parts[2] = tag.toString("base64url");

  assert.throws(() =>
    decrypt(parts.join("."), context)
  );
});

test("modified ciphertext prevents decryption", () => {
  const context = derive(fixture());

  const parts = encrypt(
    PLAINTEXT,
    context
  ).split(".");

  const ciphertext = Buffer.from(
    parts[3],
    "base64url"
  );

  ciphertext[0] ^= 1;

  parts[3] = ciphertext.toString("base64url");

  assert.throws(() =>
    decrypt(parts.join("."), context)
  );
});

test("different encryption key prevents decryption", () => {
  const context = derive(fixture());

  const encrypted = encrypt(
    PLAINTEXT,
    context
  );

  const previous =
    env.SKIPPER_CORRESPONDENCE_ENCRYPTION_KEY;

  try {
    env.SKIPPER_CORRESPONDENCE_ENCRYPTION_KEY =
      crypto.randomBytes(32).toString("hex");

    assert.throws(() =>
      decrypt(encrypted, context)
    );
  } finally {
    env.SKIPPER_CORRESPONDENCE_ENCRYPTION_KEY =
      previous;
  }
});

test("missing encryption key fails closed", () => {
  const previous =
    env.SKIPPER_CORRESPONDENCE_ENCRYPTION_KEY;

  try {
    delete env.SKIPPER_CORRESPONDENCE_ENCRYPTION_KEY;

    assert.throws(
      () => encrypt(PLAINTEXT, derive(fixture())),
      /encryption is unavailable/
    );
  } finally {
    env.SKIPPER_CORRESPONDENCE_ENCRYPTION_KEY =
      previous;
  }
});
