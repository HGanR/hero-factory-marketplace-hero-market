const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const crypto = require("node:crypto");

const filename =
  "src/lib/executive-agent/skipper-correspondence-store.ts";

const compiled = ts.transpileModule(
  fs.readFileSync(filename, "utf8") +
  "\nexport { persistSkipperIncomingMessage };",
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }
).outputText;

const OWNERSHIP =
  "SKIPPER_INCOMING_MESSAGE_OWNERSHIP_ENABLED";

const CAMPAIGN =
  "SKIPPER_CAMPAIGN_MESSAGE_PERSISTENCE_ENABLED";

const SYNC =
  "SKIPPER_CORRESPONDENCE_SYNC_ENABLED";

const MAILBOX = "skipper@example.com";
const AGENT = "skipper-agent";

const mailboxKey = crypto
  .createHash("sha256")
  .update(MAILBOX)
  .digest("hex");

const reservation = {
  mailboxKey,
  ownerId: "test-reservation",
};

const message = {
  agentId: AGENT,
  gmailMessageId: "message123",
  gmailThreadId: "thread123",
  senderHeader: "member@example.com",
  subject: "Test subject",
  bodyText: "Test message",
  receivedAt: new Date("2026-12-26T12:00:00Z"),
};

const recordId = crypto
  .createHash("sha256")
  .update(JSON.stringify([
    AGENT,
    message.gmailMessageId,
  ]))
  .digest("hex");

function harness(options = {}) {
  const events = [];
  const queries = [];
  const controller = new AbortController();

  const env = {
    [SYNC]: "true",
    [OWNERSHIP]: "true",
    [CAMPAIGN]: "false",
    ...options.env,
  };

  const state = {
    events,
    queries,
    controller,
    env,
    ownershipInput: null,
  };

  function checkpoint(name) {
    events.push(name);
    options.checkpoint?.(name, state);
  }

  const db = {
    select() {
      const chain = {
        from() {
          return chain;
        },
        where() {
          return chain;
        },
        limit() {
          return Promise.resolve([]);
        },
        then(resolve, reject) {
          return Promise.resolve([]).then(resolve, reject);
        },
      };

      return chain;
    },

    async execute(query) {
      queries.push(query);

      if (
        query.text.includes(
          "UPDATE skipper_correspondence_sync_reservations"
        )
      ) {
        checkpoint("fence");

        return [{
          affectedRows: options.fenceRows ?? 1,
        }, []];
      }

      if (
        query.text.includes(
          "INSERT INTO skipper_incoming_correspondence"
        )
      ) {
        checkpoint("insert");

        if (options.insertFailure) {
          throw new Error("INSERT_FAILED");
        }

        return [{ affectedRows: 1 }, []];
      }

      if (
        query.text.includes(
          "FROM skipper_incoming_correspondence"
        )
      ) {
        checkpoint("confirm");

        return [
          options.confirmationRows ?? [{ id: recordId }],
          [],
        ];
      }

      throw new Error("UNEXPECTED_SQL");
    },
  };

  const dependencies = {
    "server-only": {},

    "node:crypto": crypto,

    "drizzle-orm": {
      sql(strings, ...values) {
        return {
          text: strings.join("?"),
          values,
        };
      },
      and(...values) {
        return values;
      },
      eq(...values) {
        return values;
      },
    },

    "@/lib/db/schema": {
      marketplaceUsers: {
        id: "id",
        email: "email",
      },
      emailNotifications: {
        id: "id",
        userId: "userId",
        recipientEmail: "recipientEmail",
        metadata: "metadata",
        emailType: "emailType",
        status: "status",
      },
    },

    "./skipper-correspondence-suppression": {
      requestsSkipperCorrespondenceSuppression() {
        return false;
      },
    },

    "./skipper-correspondence-reservation": {
      async assertSkipperSyncReservation() {
        checkpoint("reservation");
      },
    },

    "./skipper-google-config": {
      getSkipperGoogleConfig() {
        return {
          mailbox: MAILBOX,
          agentId: AGENT,
        };
      },
    },

    "./skipper-correspondence-identity": {
      normalizeCorrespondenceAddress(value) {
        return value;
      },

      associateSkipperCorrespondence() {
        return {
          senderEmail: "member@example.com",
          memberId: null,
          outboundNotificationId: null,
          classification: "UNMATCHED",
        };
      },
    },

    "./skipper-correspondence-encryption": {
      encryptSkipperCorrespondence(value, id) {
        checkpoint("encrypt");
        assert.equal(id, recordId);
        return "synthetic-encrypted-content";
      },
    },

    "./skipper-incoming-mail": {},

    "./skipper-correspondence-db": {
      async withSkipperCorrespondenceDb(signal, run) {
        return run({
          async transaction(callback) {
            checkpoint("begin");

            try {
              const result = await callback(db);
              checkpoint("commit");
              return result;
            } catch (error) {
              checkpoint("rollback");
              throw error;
            }
          },
        });
      },
    },

    "./skipper-legacy-campaign-origin-guard": {
      async inspectSkipperLegacyCampaignOrigin(
        transaction,
        providerThreadId,
        signal
      ) {
        assert.equal(transaction, db);
        assert.equal(signal, controller.signal);
        assert.equal(
          providerThreadId,
          message.gmailThreadId
        );

        checkpoint("origin");

        if (options.originFailure) {
          throw new Error(
            "LEGACY_CAMPAIGN_ORIGIN_UNCONFIRMED"
          );
        }

        const receipt = {
          providerThreadId,
          disposition: "no_campaign_origin_found",
          checkedInTransaction: true,
          commitConfirmed: false,
          ownershipAuthorized: false,
          persistenceAuthorized: false,
          replyAuthorized: false,
          notificationAuthorized: false,
          transmissionAuthorized: false,
          ownershipReleaseAllowed: false,
          ...options.originReceipt,
        };

        return options.mutableOriginReceipt
          ? receipt
          : Object.freeze(receipt);
      },
    },

    "./skipper-incoming-message-ownership": {
      async acquireSkipperIncomingMessageOwnership(
        transaction,
        input,
        signal
      ) {
        assert.equal(transaction, db);
        assert.equal(signal, controller.signal);

        state.ownershipInput = input;

        checkpoint("ownership");

        if (options.ownershipFailure) {
          throw new Error(
            "INCOMING_MESSAGE_OWNERSHIP_CONFLICT"
          );
        }

        return {
          ownership: input,
          ownershipConfirmedInTransaction: true,
          commitConfirmed: false,
          replyAuthorized: false,
          notificationAuthorized: false,
          transmissionAuthorized: false,
          ownershipReleaseAllowed: false,
          ...options.receipt,
        };
      },
    },
  };

  const moduleObject = { exports: {} };

  vm.runInNewContext(compiled, {
    module: moduleObject,
    exports: moduleObject.exports,
    process: { env },
    require(name) {
      if (
        Object.prototype.hasOwnProperty.call(
          dependencies, name
        )
      ) {
        return dependencies[name];
      }

      throw new Error("Unexpected dependency: " + name);
    },
  }, { filename });

  return {
    ...state,

    persist(
      input = message,
      lease = reservation
    ) {
      return moduleObject.exports
        .persistSkipperIncomingMessage(
          input,
          lease,
          controller.signal
        );
    },

    getOwnershipInput() {
      return state.ownershipInput;
    },
  };
}

test("legacy ownership executes inside fenced transaction",
  async () => {
    const h = harness();

    await h.persist();

    assert.deepEqual(h.events, [
      "reservation",
      "encrypt",
      "begin",
      "fence",
      "origin",
      "ownership",
      "insert",
      "confirm",
      "commit",
    ]);

    const owner = h.getOwnershipInput();

    assert.equal(owner.mailboxKey, mailboxKey);
    assert.equal(owner.agentId, AGENT);
    assert.equal(owner.ownerKind, "legacy");
    assert.equal(owner.ownerRecordId, recordId);
    assert.equal(owner.campaignRequestId, null);
    assert.equal(
      owner.providerMessageId,
      message.gmailMessageId
    );
    assert.equal(
      owner.providerThreadId,
      message.gmailThreadId
    );
  }
);

test("disabled ownership preserves legacy persistence",
  async () => {
    const h = harness({
      env: { [OWNERSHIP]: "false" },
    });

    await h.persist();

    assert.ok(!h.events.includes("ownership"));
    assert.ok(h.events.includes("commit"));
  }
);

test("campaign persistence cannot bypass shared ownership",
  async () => {
    const h = harness({
      env: {
        [OWNERSHIP]: "false",
        [CAMPAIGN]: "true",
      },
    });

    await assert.rejects(
      h.persist(),
      /shared incoming ownership required/
    );

    assert.equal(h.events.length, 0);
  }
);

test("disabled synchronization performs no persistence",
  async () => {
    const h = harness({
      env: { [SYNC]: "false" },
    });

    await assert.rejects(h.persist(), /disabled/);

    assert.equal(h.events.length, 0);
  }
);

test("incorrect mailbox reservation is rejected",
  async () => {
    const h = harness();

    await assert.rejects(
      h.persist(message, {
        ...reservation,
        mailboxKey: "b".repeat(64),
      }),
      /mailbox mismatch/
    );

    assert.equal(h.events.length, 0);
  }
);

test("incorrect agent identity is rejected",
  async () => {
    const h = harness();

    await assert.rejects(
      h.persist({
        ...message,
        agentId: "other-agent",
      }),
      /identity mismatch/
    );

    assert.ok(!h.events.includes("begin"));
  }
);

test("failed transaction fence prevents ownership",
  async () => {
    const h = harness({ fenceRows: 0 });

    await assert.rejects(
      h.persist(),
      /transaction fence rejected/
    );

    assert.ok(!h.events.includes("ownership"));
    assert.ok(!h.events.includes("insert"));
    assert.ok(h.events.includes("rollback"));
  }
);

test("ownership conflict prevents correspondence insertion",
  async () => {
    const h = harness({ ownershipFailure: true });

    await assert.rejects(
      h.persist(),
      /INCOMING_MESSAGE_OWNERSHIP_CONFLICT/
    );

    assert.ok(!h.events.includes("insert"));
    assert.ok(!h.events.includes("commit"));
    assert.ok(h.events.includes("rollback"));
  }
);

for (const [field, value] of [
  ["ownershipConfirmedInTransaction", false],
  ["commitConfirmed", true],
  ["replyAuthorized", true],
  ["notificationAuthorized", true],
  ["transmissionAuthorized", true],
  ["ownershipReleaseAllowed", true],
]) {
  test(`reject invalid ownership receipt: ${field}`,
    async () => {
      const h = harness({
        receipt: { [field]: value },
      });

      await assert.rejects(
        h.persist(),
        /ownership unconfirmed/
      );

      assert.ok(!h.events.includes("insert"));
      assert.ok(h.events.includes("rollback"));
    }
  );
}

test("insertion failure aborts shared transaction",
  async () => {
    const h = harness({ insertFailure: true });

    await assert.rejects(h.persist(), /INSERT_FAILED/);

    assert.ok(h.events.includes("ownership"));
    assert.ok(h.events.includes("rollback"));
    assert.ok(!h.events.includes("commit"));
  }
);

test("missing persistence confirmation aborts transaction",
  async () => {
    const h = harness({ confirmationRows: [] });

    await assert.rejects(
      h.persist(),
      /persistence not confirmed/
    );

    assert.ok(h.events.includes("rollback"));
    assert.ok(!h.events.includes("commit"));
  }
);

test("substituted record confirmation aborts transaction",
  async () => {
    const h = harness({
      confirmationRows: [{ id: "b".repeat(64) }],
    });

    await assert.rejects(
      h.persist(),
      /persistence not confirmed/
    );

    assert.ok(h.events.includes("rollback"));
  }
);

for (const stage of [
  "fence",
  "ownership",
  "confirm",
]) {
  test(`ownership flag change at ${stage} aborts transaction`,
    async () => {
      const h = harness({
        checkpoint(name, state) {
          if (name === stage) {
            state.env[OWNERSHIP] = "false";
          }
        },
      });

      await assert.rejects(
        h.persist(),
        /ownership mode changed/
      );

      assert.ok(h.events.includes("rollback"));
      assert.ok(!h.events.includes("commit"));

      if (stage !== "confirm") {
        assert.ok(!h.events.includes("insert"));
      }
    }
  );

  test(`cancellation at ${stage} aborts transaction`,
    async () => {
      const h = harness({
        checkpoint(name, state) {
          if (name === stage) {
            state.controller.abort();
          }
        },
      });

      await assert.rejects(h.persist());

      assert.ok(h.events.includes("rollback"));
      assert.ok(!h.events.includes("commit"));
    }
  );
}

test("campaign activation during unguarded write aborts",
  async () => {
    const h = harness({
      env: { [OWNERSHIP]: "false" },

      checkpoint(name, state) {
        if (name === "fence") {
          state.env[CAMPAIGN] = "true";
        }
      },
    });

    await assert.rejects(
      h.persist(),
      /shared incoming ownership required/
    );

    assert.ok(!h.events.includes("insert"));
    assert.ok(h.events.includes("rollback"));
  }
);

test("persistence confirmation binds exact thread identity",
  async () => {
    const h = harness();

    await h.persist();

    const query = h.queries.find(
      item => item.text.includes(
        "FROM skipper_incoming_correspondence"
      )
    );

    assert.match(
      query.text,
      /AND BINARY gmailThreadId = \?/
    );

    assert.ok(
      query.values.includes(message.gmailThreadId)
    );
  }
);

test("plaintext subject and body are excluded from insertion",
  async () => {
    const h = harness();

    await h.persist();

    const query = h.queries.find(
      item => item.text.includes(
        "INSERT INTO skipper_incoming_correspondence"
      )
    );

    assert.ok(
      query.values.includes("synthetic-encrypted-content")
    );

    assert.ok(query.values.includes("[Encrypted subject]"));

    assert.ok(!query.values.includes(message.subject));
    assert.ok(!query.values.includes(message.bodyText));
  }
);

function assertNoLegacyWrite(h) {
  assert.ok(!h.events.includes("ownership"));
  assert.ok(!h.events.includes("insert"));
  assert.ok(!h.events.includes("confirm"));

  assert.equal(
    h.queries.some(query =>
      /INSERT INTO skipper_incoming_correspondence/i
        .test(query.text)
    ),
    false
  );

  assert.equal(
    h.queries.some(query =>
      /INSERT INTO skipper_correspondence_preferences/i
        .test(query.text)
    ),
    false
  );
}

test("ordinary legacy origin returns committed persistence",
  async () => {
    const h = harness();

    assert.equal(await h.persist(), true);

    assert.ok(h.events.includes("origin"));
    assert.ok(h.events.includes("ownership"));
    assert.ok(h.events.includes("insert"));
    assert.ok(h.events.includes("commit"));
  }
);

test("campaign origin is excluded without legacy ownership",
  async () => {
    const h = harness({
      originReceipt: {
        disposition: "campaign_or_ambiguous",
      },
    });

    assert.equal(await h.persist(), false);

    assert.deepEqual(h.events, [
      "reservation",
      "encrypt",
      "begin",
      "fence",
      "origin",
      "commit",
    ]);

    assertNoLegacyWrite(h);
  }
);

test("ambiguous campaign origin never enters legacy storage",
  async () => {
    const h = harness({
      originReceipt: {
        disposition: "campaign_or_ambiguous",
      },
    });

    assert.equal(await h.persist(), false);

    assertNoLegacyWrite(h);
    assert.ok(!h.events.includes("rollback"));
  }
);

test("origin lookup failure aborts the transaction",
  async () => {
    const h = harness({
      originFailure: true,
    });

    await assert.rejects(
      h.persist(),
      /LEGACY_CAMPAIGN_ORIGIN_UNCONFIRMED/
    );

    assertNoLegacyWrite(h);
    assert.ok(h.events.includes("rollback"));
    assert.ok(!h.events.includes("commit"));
  }
);

test("mutable origin receipt is rejected",
  async () => {
    const h = harness({
      mutableOriginReceipt: true,
    });

    await assert.rejects(
      h.persist(),
      /legacy campaign origin unconfirmed/
    );

    assertNoLegacyWrite(h);
    assert.ok(h.events.includes("rollback"));
  }
);

for (const [field, value] of [
  ["providerThreadId", "SubstitutedThread"],
  ["disposition", "unknown"],
  ["checkedInTransaction", false],
  ["commitConfirmed", true],
  ["ownershipAuthorized", true],
  ["persistenceAuthorized", true],
  ["replyAuthorized", true],
  ["notificationAuthorized", true],
  ["transmissionAuthorized", true],
  ["ownershipReleaseAllowed", true],
]) {
  test(`reject invalid origin receipt: ${field}`,
    async () => {
      const h = harness({
        originReceipt: {
          [field]: value,
        },
      });

      await assert.rejects(
        h.persist(),
        /legacy campaign origin unconfirmed/
      );

      assertNoLegacyWrite(h);
      assert.ok(h.events.includes("rollback"));
      assert.ok(!h.events.includes("commit"));
    }
  );
}

test("cancellation during origin inspection aborts persistence",
  async () => {
    const h = harness({
      checkpoint(name, state) {
        if (name === "origin") {
          state.controller.abort();
        }
      },
    });

    await assert.rejects(h.persist());

    assertNoLegacyWrite(h);
    assert.ok(h.events.includes("rollback"));
    assert.ok(!h.events.includes("commit"));
  }
);

test("ownership mode change during origin inspection aborts",
  async () => {
    const h = harness({
      checkpoint(name, state) {
        if (name === "origin") {
          state.env[OWNERSHIP] = "false";
        }
      },
    });

    await assert.rejects(
      h.persist(),
      /ownership mode changed/
    );

    assertNoLegacyWrite(h);
    assert.ok(h.events.includes("rollback"));
  }
);

test("sync disablement during origin inspection aborts",
  async () => {
    const h = harness({
      checkpoint(name, state) {
        if (name === "origin") {
          state.env[SYNC] = "false";
        }
      },
    });

    await assert.rejects(
      h.persist(),
      /disabled/
    );

    assertNoLegacyWrite(h);
    assert.ok(h.events.includes("rollback"));
  }
);

test("disabled shared ownership preserves ordinary persistence",
  async () => {
    const h = harness({
      env: {
        [OWNERSHIP]: "false",
      },
    });

    assert.equal(await h.persist(), true);

    assert.ok(!h.events.includes("origin"));
    assert.ok(!h.events.includes("ownership"));
    assert.ok(h.events.includes("insert"));
    assert.ok(h.events.includes("commit"));
  }
);

test("failed mailbox fence prevents origin inspection",
  async () => {
    const h = harness({
      fenceRows: 0,
    });

    await assert.rejects(
      h.persist(),
      /transaction fence rejected/
    );

    assert.ok(!h.events.includes("origin"));
    assertNoLegacyWrite(h);
    assert.ok(h.events.includes("rollback"));
  }
);

test("blocked disposition cannot override invalid authority",
  async () => {
    const h = harness({
      originReceipt: {
        disposition: "campaign_or_ambiguous",
        persistenceAuthorized: true,
      },
    });

    await assert.rejects(
      h.persist(),
      /legacy campaign origin unconfirmed/
    );

    assertNoLegacyWrite(h);
    assert.ok(h.events.includes("rollback"));
    assert.ok(!h.events.includes("commit"));
  }
);
