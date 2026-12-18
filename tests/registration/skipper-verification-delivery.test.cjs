
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const root = path.resolve(__dirname, "../..");

const source = fs.readFileSync(
  path.join(
    root,
    "src/lib/marketplace/skipper-verification-delivery.ts"
  ),
  "utf8"
);

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022
  }
}).outputText;

function fixture(options = {}) {
  const calls = [];
  const mod = { exports: {} };
  const token = "ab".repeat(32);

  const owned = {
    memberId: 7,
    claimId: "test-claim",
    recipientEmail: "member@example.test",
    encryptedToken: "synthetic-envelope",
    tokenHash: "cd".repeat(32)
  };

  const env = {
    SKIPPER_EMAIL_VERIFICATION_ENABLED: "true",
    SKIPPER_VERIFICATION_DELIVERY_ENABLED: "true",
    SKIPPER_OUTREACH_AGENT_ID: "test-agent",
    SKIPPER_OUTREACH_MAILBOX: "skipper@example.test",
    ...options.env
  };

  let loads = 0;

  const dependencies = {
    "server-only": {},

    "@/lib/agent-plugins/google-token": {
      async getValidSkipperGoogleAccessToken() {
        calls.push("oauth");
        return options.noToken ? null : "test-access-token";
      }
    },

    "./skipper-verification-delivery-claims": {
      async listDueSkipperVerifications() {
        calls.push("list");
        return options.candidates ?? [7];
      },

      async claimSkipperVerification() {
        calls.push("claim");
        return options.claimDenied ? null : "test-claim";
      },

      async loadOwnedSkipperVerification() {
        calls.push("load");
        loads++;

        if (options.noOwnership) return null;

        if (options.changedConsent && loads > 1) {
          return null;
        }

        return {
          ...owned,
          recipientEmail:
            options.recipient ?? owned.recipientEmail
        };
      },

      async finalizeSkipperVerification() {
        calls.push("finalize");
        return !options.finalizeFailed;
      },

      async reviewSkipperVerification() {
        calls.push("review");
        return !options.reviewFailed;
      }
    },

    "./skipper-verification-outbox": {
      decryptSkipperVerificationCredential() {
        calls.push("decrypt");

        if (options.decryptFailed) {
          throw new Error("Synthetic decryption failure");
        }

        return token;
      }
    },

    "./skipper-email-verification": {
      matchesSkipperVerificationToken() {
        return !options.hashMismatch;
      }
    }
  };

  let message = null;

  async function fakeFetch(url, init) {
    if (url.endsWith("/profile")) {
      calls.push("profile");

      return new Response(JSON.stringify({
        emailAddress:
          options.mailbox ?? "skipper@example.test"
      }));
    }

    if (url.endsWith("/messages/send")) {
      calls.push("send");

      assert.equal(init.method, "POST");
      assert.equal(init.redirect, "error");
      assert.ok(init.signal);

      const payload = JSON.parse(init.body);

      message = Buffer.from(
        payload.raw, "base64url"
      ).toString("utf8");

      if (options.providerFailure) {
        throw new Error("Synthetic network interruption");
      }

      if (options.providerRejected) {
        return new Response("Rejected", { status: 403 });
      }

      if (options.oversizedResponse) {
        return new Response("x".repeat(65537));
      }

      return new Response(JSON.stringify(
        options.invalidProviderId
          ? { id: "invalid id" }
          : { id: "message123", threadId: "thread123" }
      ));
    }

    throw new Error("Unexpected provider request");
  }

  vm.runInNewContext(compiled, {
    module: mod,
    exports: mod.exports,

    require(name) {
      if (Object.hasOwn(dependencies, name)) {
        return dependencies[name];
      }

      throw new Error("Unexpected dependency: " + name);
    },

    Buffer,
    AbortSignal,
    TextDecoder,
    process: { env },
    fetch: fakeFetch
  });

  return {
    calls,
    token,
    getMessage: () => message,
    run: signal =>
      mod.exports.deliverSkipperVerification({}, signal)
  };
}

test("disabled verification prevents provider access", async () => {
  const f = fixture({
    env: {
      SKIPPER_EMAIL_VERIFICATION_ENABLED: "false"
    }
  });

  await f.run();
  assert.equal(f.calls.length, 0);
});

test("disabled delivery prevents provider access", async () => {
  const f = fixture({
    env: {
      SKIPPER_VERIFICATION_DELIVERY_ENABLED: "false"
    }
  });

  await f.run();
  assert.equal(f.calls.length, 0);
});

test("empty queue prevents OAuth and Gmail access", async () => {
  const f = fixture({ candidates: [] });

  await f.run();
  assert.deepEqual(f.calls, ["list"]);
});

test("missing OAuth token prevents transmission", async () => {
  const f = fixture({ noToken: true });

  await f.run();
  assert.ok(!f.calls.includes("send"));
  assert.ok(!f.calls.includes("claim"));
});

test("incorrect mailbox prevents delivery claims", async () => {
  const f = fixture({
    mailbox: "unauthorized@example.test"
  });

  await assert.rejects(
    () => f.run(),
    /mailbox identity mismatch/
  );

  assert.ok(!f.calls.includes("claim"));
  assert.ok(!f.calls.includes("send"));
});

test("denied claim prevents duplicate transmission", async () => {
  const f = fixture({ claimDenied: true });

  const result = await f.run();

  assert.equal(result.blocked, 1);
  assert.ok(!f.calls.includes("send"));
});

test("lost ownership prevents transmission", async () => {
  const f = fixture({ noOwnership: true });

  const result = await f.run();

  assert.equal(result.review, 1);
  assert.ok(!f.calls.includes("send"));
});

test("decryption failure prevents transmission", async () => {
  const f = fixture({ decryptFailed: true });

  await f.run();

  assert.ok(!f.calls.includes("send"));
  assert.ok(f.calls.includes("review"));
});

test("credential hash mismatch prevents transmission", async () => {
  const f = fixture({ hashMismatch: true });

  await f.run();

  assert.ok(!f.calls.includes("send"));
  assert.ok(f.calls.includes("review"));
});

test("recipient header injection prevents transmission", async () => {
  const f = fixture({
    recipient: "member@example.test\r\nBcc: attacker@example.test"
  });

  await f.run();
  assert.ok(!f.calls.includes("send"));
});

test("changed consent prevents transmission", async () => {
  const f = fixture({ changedConsent: true });

  await f.run();

  assert.ok(!f.calls.includes("send"));
  assert.ok(f.calls.includes("review"));
});

test("successful delivery sends fixed verification message", async () => {
  const f = fixture();

  const result = await f.run();

  assert.equal(result.sent, 1);
  assert.equal(
    f.calls.filter(c => c === "send").length, 1
  );

  assert.ok(f.calls.includes("finalize"));

  const message = f.getMessage();

  assert.match(message, /To: member@example.test/);

  assert.match(
    message,
    /Subject: Confirm your TroothHurtz email address/
  );

  const body = Buffer.from(
    message.split("\r\n\r\n")[1],
    "base64"
  ).toString("utf8");

  assert.ok(body.includes(
    "https://troothhurtz.app/skipper/verify-email#token="
    + f.token
  ));

  assert.ok(body.includes(
    "Email confirmation does not approve your account."
  ));
});

test("successful invocation sends at most one email", async () => {
  const f = fixture({ candidates: [7, 8, 9] });

  const result = await f.run();

  assert.equal(result.sent, 1);
  assert.equal(
    f.calls.filter(c => c === "send").length, 1
  );
});

test("uncertain transmission requires review without retry", async () => {
  const f = fixture({
    candidates: [7, 8],
    providerFailure: true
  });

  const result = await f.run();

  assert.equal(result.review, 1);
  assert.equal(
    f.calls.filter(c => c === "send").length, 1
  );

  assert.ok(!f.calls.includes("finalize"));
});

test("provider rejection requires review", async () => {
  const f = fixture({ providerRejected: true });

  const result = await f.run();

  assert.equal(result.review, 1);
  assert.ok(!f.calls.includes("finalize"));
});

test("oversized provider response requires review", async () => {
  const f = fixture({ oversizedResponse: true });

  const result = await f.run();

  assert.equal(result.review, 1);
  assert.ok(!f.calls.includes("finalize"));
});

test("invalid provider identifiers prevent finalization", async () => {
  const f = fixture({ invalidProviderId: true });

  const result = await f.run();

  assert.equal(result.review, 1);
  assert.ok(!f.calls.includes("finalize"));
});

test("failed finalization does not retransmit", async () => {
  const f = fixture({ finalizeFailed: true });

  const result = await f.run();

  assert.equal(result.review, 1);
  assert.equal(
    f.calls.filter(c => c === "send").length, 1
  );
});

test("failed reconciliation stops execution", async () => {
  const f = fixture({
    providerFailure: true,
    reviewFailed: true
  });

  await assert.rejects(
    () => f.run(),
    /requires reconciliation/
  );

  assert.equal(
    f.calls.filter(c => c === "send").length, 1
  );
});

test("cancelled invocation prevents provider access", async () => {
  const f = fixture();
  const controller = new AbortController();

  controller.abort();

  await assert.rejects(
    () => f.run(controller.signal)
  );

  assert.equal(f.calls.length, 0);
});
