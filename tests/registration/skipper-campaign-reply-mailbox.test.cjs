const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const ts = require("typescript");

const source = fs.readFileSync(
  path.resolve(
    __dirname,
    "../../src/lib/executive-agent/skipper-campaign-reply-mailbox.ts"
  ),
  "utf8"
);

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022
  }
}).outputText;

const FLAG =
  "SKIPPER_CAMPAIGN_REPLY_MAILBOX_ENABLED";

const MAILBOX = "skipper@example.test";
const AGENT = "skipper-test-agent";

const KEY = crypto.createHash("sha256")
  .update(MAILBOX, "utf8")
  .digest("hex");

const RESTRICTED = [
  "providerIdentityVerified",
  "mailboxReadAuthorized",
  "recipientVerified",
  "queueClaimAuthorized",
  "decryptionAuthorized",
  "draftAuthorized",
  "replyAuthorized",
  "notificationAuthorized",
  "transmissionAuthorized",
  "ownershipReleaseAllowed",
  "automaticRetryAllowed",
  "commitConfirmed"
];

function fixture(t) {
  const saved = new Map(
    [FLAG, "ADMIN_USERNAME"].map(
      key => [key, process.env[key]]
    )
  );

  t.after(() => {
    for (const [key, value] of saved) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  process.env[FLAG] = "true";
  process.env.ADMIN_USERNAME = "executive-test";

  const config = {
    clientId: "synthetic-client",
    clientSecret: "synthetic-secret",
    agentId: AGENT,
    mailbox: MAILBOX,
    redirectUri:
      "https://example.test/api/agent-plugins/oauth/google/callback",
    scopes: [
      "https://www.googleapis.com/auth/gmail.readonly",
      "https://www.googleapis.com/auth/gmail.compose"
    ]
  };

  const controller = new AbortController();

  let reads = 0;
  let configError = null;

  const module = { exports: {} };

  function mockRequire(name) {
    switch (name) {
      case "server-only":
        return {};

      case "node:crypto":
        return crypto;

      case "./skipper-google-config":
        return {
          getSkipperGoogleConfig() {
            reads++;

            if (configError) throw configError;

            return {
              ...config,
              scopes: [...config.scopes]
            };
          }
        };

      case "./skipper-correspondence-identity":
        return {
          normalizeCorrespondenceAddress(value) {
            if (typeof value !== "string") {
              return null;
            }

            const normalized =
              value.trim().toLowerCase();

            return /^[^\s@]+@[^\s@]+\.[^\s@]+$/
              .test(normalized)
              ? normalized
              : null;
          }
        };

      default:
        throw new Error(
          "UNEXPECTED_DEPENDENCY: " + name
        );
    }
  }

  new Function(
    "require",
    "module",
    "exports",
    compiled
  )(
    mockRequire,
    module,
    module.exports
  );

  return {
    config,
    controller,

    reads: () => reads,

    failConfiguration(error) {
      configError = error;
    },

    create() {
      return module.exports
        .createSkipperCampaignReplyMailboxGuard(
          controller.signal
        );
    }
  };
}

test("canonical mailbox identity is frozen and restricted", t => {
  const f = fixture(t);
  const guard = f.create();

  assert.ok(Object.isFrozen(guard));
  assert.ok(Object.isFrozen(guard.identity));

  assert.equal(guard.identity.mailboxKey, KEY);
  assert.equal(guard.identity.agentId, AGENT);
  assert.equal(
    guard.identity.configurationBound,
    true
  );

  for (const field of RESTRICTED) {
    assert.equal(guard.identity[field], false);
  }

  assert.deepEqual(
    Object.keys(guard.identity).sort(),
    [
      "mailboxKey",
      "agentId",
      "configurationBound",
      ...RESTRICTED
    ].sort()
  );

  guard.assertCurrent();
  guard.assertIdentity(KEY, AGENT);
});

test("mailbox normalization preserves incoming identity", t => {
  const f = fixture(t);

  f.config.mailbox =
    "  SKIPPER@EXAMPLE.TEST  ";

  assert.equal(
    f.create().identity.mailboxKey,
    KEY
  );
});

test("identity receipt excludes OAuth configuration", t => {
  const f = fixture(t);
  const guard = f.create();

  const serialized = JSON.stringify(guard);

  for (const value of [
    f.config.clientId,
    f.config.clientSecret,
    f.config.mailbox,
    f.config.redirectUri,
    ...f.config.scopes
  ]) {
    assert.equal(
      serialized.includes(value),
      false
    );
  }
});

for (const value of [
  undefined,
  "",
  "false",
  "TRUE",
  "1"
]) {
  test(
    "disabled mailbox flag: " + String(value),
    t => {
      const f = fixture(t);

      if (value === undefined) {
        delete process.env[FLAG];
      } else {
        process.env[FLAG] = value;
      }

      assert.equal(f.create(), null);
      assert.equal(f.reads(), 0);
    }
  );
}

for (const value of [
  undefined,
  "",
  "   "
]) {
  test(
    "missing executive identity: " + String(value),
    t => {
      const f = fixture(t);

      if (value === undefined) {
        delete process.env.ADMIN_USERNAME;
      } else {
        process.env.ADMIN_USERNAME = value;
      }

      assert.equal(f.create(), null);
      assert.equal(f.reads(), 0);
    }
  );
}

for (const mailbox of [
  "",
  "invalid",
  "missing-domain@",
  "two@@example.test",
  "space here@example.test",
  "a".repeat(321) + "@example.test"
]) {
  test("invalid mailbox rejected: " + mailbox, t => {
    const f = fixture(t);

    f.config.mailbox = mailbox;

    assert.throws(
      () => f.create(),
      /CAMPAIGN_REPLY_MAILBOX_UNCONFIRMED/
    );
  });
}

for (const agentId of [
  "",
  "agent with spaces",
  "agent/path",
  "agent@invalid",
  "a".repeat(192)
]) {
  test("invalid agent rejected: " + agentId, t => {
    const f = fixture(t);

    f.config.agentId = agentId;

    assert.throws(
      () => f.create(),
      /CAMPAIGN_REPLY_MAILBOX_UNCONFIRMED/
    );
  });
}

for (const [field, replacement] of [
  ["clientId", "replacement-client"],
  ["clientSecret", "replacement-secret"],
  ["agentId", "replacement-agent"],
  ["mailbox", "other@example.test"],
  ["redirectUri", "https://other.example.test/callback"],
  ["scopes", ["replacement-scope"]],
  ["scopes", [
    "https://www.googleapis.com/auth/gmail.compose",
    "https://www.googleapis.com/auth/gmail.readonly"
  ]]
]) {
  test("configuration substitution rejected: " + field, t => {
    const f = fixture(t);
    const guard = f.create();

    f.config[field] = replacement;

    assert.throws(
      () => guard.assertCurrent(),
      /CAMPAIGN_REPLY_MAILBOX_UNCONFIRMED/
    );
  });
}

for (const [key, agent] of [
  ["b".repeat(64), AGENT],
  [KEY, "different-agent"],
  [null, AGENT],
  [KEY, undefined],
  [KEY.toUpperCase(), AGENT],
  [{ value: KEY }, AGENT]
]) {
  test("mismatched mailbox or agent rejected", t => {
    const f = fixture(t);
    const guard = f.create();

    assert.throws(
      () => guard.assertIdentity(key, agent),
      /CAMPAIGN_REPLY_MAILBOX_UNCONFIRMED/
    );
  });
}

test("mailbox feature revocation prevents continued use", t => {
  const f = fixture(t);
  const guard = f.create();

  process.env[FLAG] = "false";

  assert.throws(
    () => guard.assertCurrent(),
    /CAMPAIGN_REPLY_MAILBOX_UNCONFIRMED/
  );
});

test("executive substitution prevents continued use", t => {
  const f = fixture(t);
  const guard = f.create();

  process.env.ADMIN_USERNAME =
    "replacement-executive";

  assert.throws(
    () => guard.assertIdentity(KEY, AGENT),
    /CAMPAIGN_REPLY_MAILBOX_UNCONFIRMED/
  );
});

test("pre-cancelled operation never reads configuration", t => {
  const f = fixture(t);

  f.controller.abort();

  assert.throws(
    () => f.create(),
    { name: "AbortError" }
  );

  assert.equal(f.reads(), 0);
});

test("cancellation prevents current configuration assertion", t => {
  const f = fixture(t);
  const guard = f.create();

  f.controller.abort();

  assert.throws(
    () => guard.assertCurrent(),
    { name: "AbortError" }
  );
});

test("cancellation prevents identity assertion", t => {
  const f = fixture(t);
  const guard = f.create();

  f.controller.abort();

  assert.throws(
    () => guard.assertIdentity(KEY, AGENT),
    { name: "AbortError" }
  );
});

test("initial configuration errors are sanitized", t => {
  const f = fixture(t);

  f.failConfiguration(
    new Error("synthetic-sensitive-error")
  );

  assert.throws(
    () => f.create(),
    {
      message:
        "CAMPAIGN_REPLY_MAILBOX_UNCONFIRMED"
    }
  );
});

test("subsequent configuration errors are sanitized", t => {
  const f = fixture(t);
  const guard = f.create();

  f.failConfiguration(
    new Error("synthetic-sensitive-error")
  );

  assert.throws(
    () => guard.assertCurrent(),
    {
      message:
        "CAMPAIGN_REPLY_MAILBOX_UNCONFIRMED"
    }
  );
});

test("canonical mailbox spelling changes preserve identity", t => {
  const f = fixture(t);
  const guard = f.create();

  f.config.mailbox =
    " SKIPPER@EXAMPLE.TEST ";

  guard.assertIdentity(KEY, AGENT);
});

test("every identity assertion revalidates configuration", t => {
  const f = fixture(t);
  const guard = f.create();

  const before = f.reads();

  guard.assertIdentity(KEY, AGENT);
  guard.assertIdentity(KEY, AGENT);

  assert.equal(f.reads(), before + 2);
});
