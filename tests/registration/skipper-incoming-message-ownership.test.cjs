const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const crypto = require("node:crypto");

const filename =
  "src/lib/executive-agent/skipper-incoming-message-ownership.ts";

const compiled = ts.transpileModule(
  fs.readFileSync(filename, "utf8"),
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }
).outputText;

const moduleObject = { exports: {} };

vm.runInNewContext(compiled, {
  module: moduleObject,
  exports: moduleObject.exports,
  require(name) {
    if (name === "server-only") return {};
    if (name === "node:crypto") return crypto;
    if (name === "drizzle-orm") {
      return {
        sql(strings, ...values) {
          return {
            text: strings.join("?"),
            values,
          };
        },
      };
    }
    throw new Error("Unexpected dependency");
  },
}, { filename });

const {
  deriveSkipperCampaignIncomingId,
  normalizeSkipperIncomingMessageOwnership,
  acquireSkipperIncomingMessageOwnership,
} = moduleObject.exports;

const MAILBOX = "a".repeat(64);
const REQUEST = "11111111-1111-4111-8111-111111111111";
const OTHER_REQUEST =
  "22222222-2222-4222-8222-222222222222";

function campaign() {
  return {
    mailboxKey: MAILBOX,
    agentId: "skipper-agent",
    providerMessageId: "message123",
    providerThreadId: "thread123",
    ownerKind: "campaign",
    ownerRecordId: deriveSkipperCampaignIncomingId(
      MAILBOX,
      "message123"
    ),
    campaignRequestId: REQUEST,
  };
}

function legacy() {
  const owner = campaign();

  return {
    ...owner,
    ownerKind: "legacy",
    ownerRecordId: crypto
      .createHash("sha256")
      .update(JSON.stringify([
        owner.agentId,
        owner.providerMessageId,
      ]))
      .digest("hex"),
    campaignRequestId: null,
  };
}

function row(owner = campaign()) {
  return {
    ...owner,
    ownershipVersion: 1,
  };
}

function harness(options = {}) {
  const calls = [];
  const controller = new AbortController();

  const transaction = {
    async execute(query) {
      calls.push(query);

      if (options.execute) {
        return options.execute(
          calls.length,
          query,
          controller
        );
      }

      if (calls.length === 1) {
        return [{ affectedRows: 1 }, []];
      }

      return [
        options.rows ?? [row()],
        [],
      ];
    },
  };

  return {
    calls,
    controller,
    acquire(input = campaign()) {
      return acquireSkipperIncomingMessageOwnership(
        transaction,
        input,
        controller.signal
      );
    },
  };
}

test("campaign record ID is deterministic", () => {
  assert.equal(
    deriveSkipperCampaignIncomingId(MAILBOX, "message123"),
    campaign().ownerRecordId
  );
});

test("campaign record ID uses expected namespace", () => {
  const expected = crypto
    .createHash("sha256")
    .update(JSON.stringify([
      "skipper-campaign-incoming-v1",
      MAILBOX,
      "message123",
    ]))
    .digest("hex");

  assert.equal(campaign().ownerRecordId, expected);
});

test("different mailbox produces different record ID", () => {
  assert.notEqual(
    deriveSkipperCampaignIncomingId(
      "b".repeat(64), "message123"
    ),
    campaign().ownerRecordId
  );
});

test("different message produces different record ID", () => {
  assert.notEqual(
    deriveSkipperCampaignIncomingId(MAILBOX, "message456"),
    campaign().ownerRecordId
  );
});

test("legacy and campaign namespaces are distinct", () => {
  assert.notEqual(
    campaign().ownerRecordId,
    legacy().ownerRecordId
  );
});

for (const owner of [campaign(), legacy()]) {
  test(`valid ${owner.ownerKind} ownership is frozen`, () => {
    const normalized =
      normalizeSkipperIncomingMessageOwnership(owner);

    assert.ok(normalized);
    assert.ok(Object.isFrozen(normalized));

    for (const key of Object.keys(owner)) {
      assert.equal(normalized[key], owner[key]);
    }
  });
}

const invalidInputs = [
  ["null", null],
  ["array", []],
  ["empty object", {}],
  ["extra field", { ...campaign(), extra: true }],
  ["missing field", (() => {
    const value = campaign();
    delete value.agentId;
    return value;
  })()],
  ["invalid mailbox", { ...campaign(), mailboxKey: "bad" }],
  ["uppercase mailbox", {
    ...campaign(), mailboxKey: "A".repeat(64)
  }],
  ["invalid agent", { ...campaign(), agentId: "" }],
  ["agent whitespace", {
    ...campaign(), agentId: "skipper agent"
  }],
  ["invalid message", {
    ...campaign(), providerMessageId: ""
  }],
  ["message control character", {
    ...campaign(), providerMessageId: "message\n123"
  }],
  ["oversized message", {
    ...campaign(), providerMessageId: "a".repeat(192)
  }],
  ["invalid thread", {
    ...campaign(), providerThreadId: ""
  }],
  ["invalid owner kind", {
    ...campaign(), ownerKind: "unknown"
  }],
  ["invalid record ID", {
    ...campaign(), ownerRecordId: "b".repeat(64)
  }],
  ["missing campaign request", {
    ...campaign(), campaignRequestId: null
  }],
  ["invalid campaign request", {
    ...campaign(), campaignRequestId: "bad"
  }],
  ["legacy campaign substitution", {
    ...legacy(), campaignRequestId: REQUEST
  }],
  ["legacy record substitution", {
    ...legacy(), ownerRecordId: campaign().ownerRecordId
  }],
  ["campaign record substitution", {
    ...campaign(), ownerRecordId: legacy().ownerRecordId
  }],
];

for (const [label, value] of invalidInputs) {
  test(`reject invalid ownership: ${label}`, async () => {
    const h = harness();

    assert.equal(
      normalizeSkipperIncomingMessageOwnership(value),
      null
    );

    await assert.rejects(
      h.acquire(value),
      /INVALID_INCOMING_MESSAGE_OWNERSHIP/
    );

    assert.equal(h.calls.length, 0);
  });
}

test("accessor properties cannot supply ownership", () => {
  const value = campaign();

  Object.defineProperty(value, "agentId", {
    get() {
      throw new Error("Accessor must not execute");
    },
  });

  assert.equal(
    normalizeSkipperIncomingMessageOwnership(value),
    null
  );
});

test("symbol properties are rejected", () => {
  const value = campaign();
  value[Symbol("extra")] = true;

  assert.equal(
    normalizeSkipperIncomingMessageOwnership(value),
    null
  );
});

test("campaign ownership confirmed without execution authority",
  async () => {
    const h = harness();
    const receipt = await h.acquire();

    assert.equal(h.calls.length, 2);
    assert.ok(Object.isFrozen(receipt));
    assert.ok(Object.isFrozen(receipt.ownership));

    assert.equal(
      receipt.ownershipConfirmedInTransaction, true
    );

    for (const key of [
      "commitConfirmed",
      "replyAuthorized",
      "notificationAuthorized",
      "transmissionAuthorized",
      "ownershipReleaseAllowed",
    ]) {
      assert.equal(receipt[key], false);
    }
  }
);

test("legacy ownership confirmed", async () => {
  const h = harness({ rows: [row(legacy())] });
  const receipt = await h.acquire(legacy());

  assert.equal(receipt.ownership.ownerKind, "legacy");
  assert.equal(h.calls.length, 2);
});

test("exact existing ownership remains idempotent",
  async () => {
    const h = harness({
      execute(number) {
        return number === 1
          ? [{ affectedRows: 0 }, []]
          : [[row()], []];
      },
    });

    const receipt = await h.acquire();

    assert.equal(
      receipt.ownershipConfirmedInTransaction, true
    );

    assert.equal(h.calls.length, 2);
  }
);

test("SQL uses atomic insertion and locked readback",
  async () => {
    const h = harness();
    await h.acquire();

    assert.match(
      h.calls[0].text,
      /INSERT INTO skipper_incoming_message_ownership/
    );

    assert.match(
      h.calls[0].text,
      /ON DUPLICATE KEY UPDATE\s+ownershipVersion = ownershipVersion/
    );

    assert.match(h.calls[1].text, /FOR UPDATE/);
    assert.match(h.calls[1].text, /LIMIT 2/);

    assert.match(h.calls[1].text, /mailboxKey = \?/);
    assert.match(h.calls[1].text, /agentId = \?/);
    assert.match(h.calls[1].text, /ownerRecordId = \?/);
  }
);

const conflicts = [
  ["mailbox", { mailboxKey: "b".repeat(64) }],
  ["agent", { agentId: "another-agent" }],
  ["message", { providerMessageId: "another-message" }],
  ["thread", { providerThreadId: "another-thread" }],
  ["owner kind", { ownerKind: "legacy" }],
  ["record ID", { ownerRecordId: "b".repeat(64) }],
  ["campaign", { campaignRequestId: OTHER_REQUEST }],
  ["missing campaign", { campaignRequestId: null }],
];

for (const [label, change] of conflicts) {
  test(`reject conflicting persisted ${label}`, async () => {
    const h = harness({
      rows: [{ ...row(), ...change }],
    });

    await assert.rejects(
      h.acquire(),
      /INCOMING_MESSAGE_OWNERSHIP_CONFLICT/
    );

    assert.equal(h.calls.length, 2);
  });
}

test("campaign cannot acquire legacy-owned message",
  async () => {
    const h = harness({ rows: [row(legacy())] });

    await assert.rejects(
      h.acquire(),
      /INCOMING_MESSAGE_OWNERSHIP_CONFLICT/
    );
  }
);

test("legacy cannot acquire campaign-owned message",
  async () => {
    const h = harness({ rows: [row(campaign())] });

    await assert.rejects(
      h.acquire(legacy()),
      /INCOMING_MESSAGE_OWNERSHIP_CONFLICT/
    );
  }
);

for (const [label, rows] of [
  ["missing record", []],
  ["duplicate records", [row(), row()]],
  ["null record", [null]],
  ["invalid record", ["invalid"]],
  ["invalid version", [{ ...row(), ownershipVersion: 2 }]],
  ["missing version", [campaign()]],
]) {
  test(`reject unconfirmed ownership: ${label}`, async () => {
    const h = harness({ rows });

    await assert.rejects(
      h.acquire(),
      /INCOMING_MESSAGE_OWNERSHIP_UNCONFIRMED/
    );
  });
}

test("canonical string database version is accepted",
  async () => {
    const h = harness({
      rows: [{ ...row(), ownershipVersion: "1" }],
    });

    assert.equal(
      (await h.acquire()).ownershipConfirmedInTransaction,
      true
    );
  }
);

test("pre-aborted request performs no database operations",
  async () => {
    const h = harness();
    h.controller.abort();

    await assert.rejects(h.acquire());
    assert.equal(h.calls.length, 0);
  }
);

for (const checkpoint of [1, 2]) {
  test(`cancellation after database operation ${checkpoint}`,
    async () => {
      const h = harness({
        execute(number, query, controller) {
          if (number === checkpoint) {
            controller.abort();
          }

          return number === 1
            ? [{ affectedRows: 1 }, []]
            : [[row()], []];
        },
      });

      await assert.rejects(h.acquire());
      assert.equal(h.calls.length, checkpoint);
    }
  );

  test(`database failure at operation ${checkpoint}`,
    async () => {
      const h = harness({
        execute(number) {
          if (number === checkpoint) {
            throw new Error("DATABASE_UNAVAILABLE");
          }

          return [{ affectedRows: 1 }, []];
        },
      });

      await assert.rejects(
        h.acquire(),
        /DATABASE_UNAVAILABLE/
      );

      assert.equal(h.calls.length, checkpoint);
    }
  );
}

test("ownership service has no independent commit or send path",
  () => {
    const source = fs.readFileSync(filename, "utf8");

    assert.doesNotMatch(
      source,
      /DELETE FROM|REPLACE INTO|fetch\(|\.commit\(|\.rollback\(|sendEmail\(/
    );
  }
);
