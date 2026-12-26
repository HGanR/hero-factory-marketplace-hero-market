const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const SOURCE =
  "src/lib/executive-agent/skipper-campaign-thread-metadata.ts";

const compiled = ts.transpileModule(
  fs.readFileSync(SOURCE, "utf8"),
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS
    }
  }
).outputText;

const moduleFixture = { exports: {} };

vm.runInNewContext(compiled, {
  module: moduleFixture,
  exports: moduleFixture.exports,
  Date,
  require(name) {
    if (name === "server-only") return {};
    throw new Error("Unexpected dependency: " + name);
  }
}, { filename: SOURCE });

const validate =
  moduleFixture.exports.validateSkipperCampaignThreadMetadata;

const NOW = 1800000000000;
const ACCEPTED = NOW - 60000;

function expected(overrides = {}) {
  return Object.freeze({
    reservationId: "skipper-" + "a".repeat(64),
    providerThreadId: "thread101",
    providerMessageId: "original101",
    providerAcceptedAtMs: ACCEPTED,
    memberId: 101,
    recipientEmail: "member@example.test",
    ...overrides
  });
}

function original(overrides = {}) {
  return {
    id: "original101",
    threadId: "thread101",
    internalDate: String(ACCEPTED - 100),
    labelIds: ["SENT"],
    ...overrides
  };
}

function incoming(overrides = {}) {
  return {
    id: "reply101",
    threadId: "thread101",
    internalDate: String(ACCEPTED + 1000),
    labelIds: ["INBOX", "UNREAD"],
    ...overrides
  };
}

function thread(messages = [original(), incoming()]) {
  return {
    id: "thread101",
    messages
  };
}

function inspect(
  input = thread(),
  selection = expected(),
  now = NOW
) {
  return validate(input, selection, now);
}

test("valid campaign conversation returns metadata", () => {
  const result = inspect();

  assert.ok(result);
  assert.equal(result.originalMessageVerified, true);
  assert.equal(result.providerThreadId, "thread101");
  assert.equal(result.originalProviderMessageId, "original101");
  assert.equal(result.incomingCandidates.length, 1);
  assert.equal(
    result.incomingCandidates[0].messageId,
    "reply101"
  );
});

test("metadata never grants operational authority", () => {
  const result = inspect();

  assert.equal(result.metadataOnly, true);

  for (const key of [
    "senderIdentityVerified",
    "contentReadAuthorized",
    "replyAuthorized",
    "notificationAuthorized",
    "transmissionAuthorized",
    "ownershipReleaseAllowed"
  ]) {
    assert.equal(result[key], false, key);
  }
});

test("returned metadata is immutable", () => {
  const result = inspect();

  assert.equal(Object.isFrozen(result), true);
  assert.equal(
    Object.isFrozen(result.incomingCandidates),
    true
  );

  assert.equal(
    Object.isFrozen(result.incomingCandidates[0]),
    true
  );

  assert.equal(
    Object.isFrozen(result.incomingCandidates[0].labels),
    true
  );
});

test("original message without replies is valid", () => {
  const result = inspect(thread([original()]));

  assert.ok(result);
  assert.equal(result.incomingCandidates.length, 0);
});

test("unfrozen selection is rejected", () => {
  assert.equal(inspect(thread(), { ...expected() }), null);
});

for (const overrides of [
  { reservationId: "invalid" },
  { providerThreadId: "" },
  { providerThreadId: "../thread" },
  { providerMessageId: "invalid/message" },
  { providerAcceptedAtMs: 0 },
  { providerAcceptedAtMs: -1 },
  { providerAcceptedAtMs: Infinity },
  { providerAcceptedAtMs: 1.5 },
  { providerAcceptedAtMs: NOW + 1 }
]) {
  test(
    "invalid persisted selection: " +
      JSON.stringify(overrides),
    () => {
      assert.equal(
        inspect(thread(), expected(overrides)),
        null
      );
    }
  );
}

for (const value of [
  null,
  [],
  "invalid",
  123,
  {},
  { id: "other-thread", messages: [original()] },
  { id: "thread101", messages: [] },
  { id: "thread101", messages: null }
]) {
  test(
    "invalid provider thread: " + JSON.stringify(value),
    () => {
      assert.equal(inspect(value), null);
    }
  );
}

test("missing original provider message is rejected", () => {
  assert.equal(inspect(thread([incoming()])), null);
});

test("original message must have SENT label", () => {
  assert.equal(
    inspect(thread([
      original({ labelIds: ["INBOX"] }),
      incoming()
    ])),
    null
  );
});

for (const label of ["DRAFT", "SPAM", "TRASH"]) {
  test("invalid original label: " + label, () => {
    assert.equal(
      inspect(thread([
        original({ labelIds: ["SENT", label] }),
        incoming()
      ])),
      null
    );
  });
}

test("duplicate original message is rejected", () => {
  assert.equal(
    inspect(thread([
      original(),
      original(),
      incoming()
    ])),
    null
  );
});

test("duplicate incoming message is rejected", () => {
  assert.equal(
    inspect(thread([
      original(),
      incoming(),
      incoming()
    ])),
    null
  );
});

for (const overrides of [
  { id: "" },
  { id: "invalid/message" },
  { id: "x".repeat(192) },
  { threadId: "unrelated-thread" },
  { internalDate: "invalid" },
  { internalDate: "-1" },
  { internalDate: "0" },
  { internalDate: "1.5" },
  { internalDate: 123 },
  { internalDate: String(NOW + 1) },
  { internalDate: "9999999999999999" },
  { labelIds: null },
  { labelIds: "INBOX" },
  { labelIds: ["INBOX", "INBOX"] },
  { labelIds: ["invalid/label"] },
  { labelIds: [123] }
]) {
  test(
    "invalid message metadata: " +
      JSON.stringify(overrides),
    () => {
      assert.equal(
        inspect(thread([
          original(),
          incoming(overrides)
        ])),
        null
      );
    }
  );
}

for (const label of [
  "SENT",
  "DRAFT",
  "SPAM",
  "TRASH"
]) {
  test("excluded incoming label: " + label, () => {
    const result = inspect(thread([
      original(),
      incoming({ labelIds: ["INBOX", label] })
    ]));

    assert.ok(result);
    assert.equal(result.incomingCandidates.length, 0);
  });
}

for (const timestamp of [
  ACCEPTED - 1000,
  ACCEPTED - 1,
  ACCEPTED
]) {
  test("historical message excluded: " + timestamp, () => {
    const result = inspect(thread([
      original(),
      incoming({ internalDate: String(timestamp) })
    ]));

    assert.ok(result);
    assert.equal(result.incomingCandidates.length, 0);
  });
}

test("candidate must follow original message timestamp", () => {
  const result = inspect(thread([
    original({
      internalDate: String(ACCEPTED + 2000)
    }),
    incoming({
      internalDate: String(ACCEPTED + 1000)
    })
  ]));

  assert.ok(result);
  assert.equal(result.incomingCandidates.length, 0);
});

test("archived incoming messages remain candidates", () => {
  const result = inspect(thread([
    original(),
    incoming({ labelIds: [] })
  ]));

  assert.ok(result);
  assert.equal(result.incomingCandidates.length, 1);
});

test("candidates are sorted chronologically", () => {
  const result = inspect(thread([
    incoming({
      id: "later",
      internalDate: String(ACCEPTED + 3000)
    }),
    original(),
    incoming({
      id: "earlier",
      internalDate: String(ACCEPTED + 1000)
    })
  ]));

  assert.equal(
    result.incomingCandidates[0].messageId,
    "earlier"
  );

  assert.equal(
    result.incomingCandidates[1].messageId,
    "later"
  );
});

test("equal timestamps receive deterministic ordering", () => {
  const result = inspect(thread([
    original(),
    incoming({ id: "reply-b" }),
    incoming({ id: "reply-a" })
  ]));

  assert.equal(
    result.incomingCandidates[0].messageId,
    "reply-a"
  );

  assert.equal(
    result.incomingCandidates[1].messageId,
    "reply-b"
  );
});

test("maximum permitted thread size is accepted", () => {
  const messages = [
    original(),
    ...Array.from({ length: 249 }, (_, index) =>
      incoming({ id: "reply" + index })
    )
  ];

  const result = inspect(thread(messages));

  assert.ok(result);
  assert.equal(result.incomingCandidates.length, 249);
});

test("oversized conversation is rejected without truncation", () => {
  const messages = [
    original(),
    ...Array.from({ length: 250 }, (_, index) =>
      incoming({ id: "reply" + index })
    )
  ];

  assert.equal(inspect(thread(messages)), null);
});

test("maximum permitted label count is accepted", () => {
  const result = inspect(thread([
    original(),
    incoming({
      labelIds: Array.from(
        { length: 100 },
        (_, index) => "Label_" + index
      )
    })
  ]));

  assert.ok(result);
});

test("oversized label collection is rejected", () => {
  assert.equal(
    inspect(thread([
      original(),
      incoming({
        labelIds: Array.from(
          { length: 101 },
          (_, index) => "Label_" + index
        )
      })
    ])),
    null
  );
});

test("message bodies never enter metadata evidence", () => {
  const result = inspect(thread([
    original(),
    incoming({
      snippet: "private message content",
      payload: {
        body: { data: "private-body" },
        headers: [
          { name: "From", value: "member@example.test" }
        ]
      }
    })
  ]));

  const serialized = JSON.stringify(result);

  assert.equal(serialized.includes("private-body"), false);
  assert.equal(
    serialized.includes("private message content"),
    false
  );
  assert.equal(serialized.includes("payload"), false);
  assert.equal(serialized.includes("headers"), false);
});

test("caller mutation cannot change returned metadata", () => {
  const input = thread();
  const result = inspect(input);

  input.messages[1].id = "substituted";
  input.messages[1].labelIds.push("SPAM");

  assert.equal(
    result.incomingCandidates[0].messageId,
    "reply101"
  );

  assert.equal(
    result.incomingCandidates[0].labels.includes("SPAM"),
    false
  );
});

for (const now of [NaN, Infinity, 0, ACCEPTED - 1]) {
  test("invalid validation time: " + now, () => {
    assert.equal(inspect(thread(), expected(), now), null);
  });
}

test("source contains no operational provider dependency", () => {
  const source = fs.readFileSync(SOURCE, "utf8");

  assert.doesNotMatch(
    source,
    /fetch\s*\(|gmail\.googleapis|getValidSkipperGoogleAccessToken|messages\/send|withSkipperCorrespondenceDb/
  );
});
