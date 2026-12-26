const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const campaignRequestId =
  "22222222-2222-4222-8222-222222222222";

const authorityGeneration =
  "11111111-1111-4111-8111-111111111111";

const registrationClaimId =
  "33333333-3333-4333-8333-333333333333";

const otherId =
  "44444444-4444-4444-8444-444444444444";

const input = Object.freeze({
  campaignRequestId,
  authorityGeneration,
  registrationClaimId,
  adminUserId: 1,
  approvalId: "standing-" + registrationClaimId,
  memberId: 7,
  recipientEmail: "member@example.test"
});

const persisted = Object.freeze({
  campaignRequestId,
  authorityGeneration,
  claimId: registrationClaimId,
  authorizedBy: 1,
  memberId: 7,
  recipientEmail: input.recipientEmail
});

const source = fs.readFileSync(
  path.join(
    __dirname,
    "../../src/lib/executive-agent/",
    "skipper-campaign-transmission-authority.ts"
  ),
  "utf8"
);

const code = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022
  }
}).outputText;

function fixture(options = {}) {
  const calls = [];
  let enabled = options.enabled !== false;

  const deps = {
    "server-only": {},

    "./skipper-authority-generation": {
      isSkipperAuthorityGeneration: value =>
        typeof value === "string" &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
          .test(value)
    },

    "./skipper-campaign-registration-claim": {
      campaignRegistrationEnabled: () => enabled
    },

    "./skipper-campaign-claim-revalidation": {
      revalidateSkipperCampaignClaim: async (...args) => {
        calls.push(args);

        if (options.error) {
          throw options.error;
        }

        if (options.afterRead) {
          options.afterRead(
            () => { enabled = false; }
          );
        }

        return Object.hasOwn(options, "persisted")
          ? options.persisted
          : persisted;
      }
    }
  };

  const module = { exports: {} };

  vm.runInNewContext(code, {
    module,
    exports: module.exports,

    require(id) {
      if (!Object.hasOwn(deps, id)) {
        throw new Error("Unexpected dependency: " + id);
      }

      return deps[id];
    }
  });

  return {
    calls,

    validate: module.exports
      .isSkipperCampaignTransmissionAuthority,

    run(value = input, signal) {
      return module.exports
        .verifySkipperCampaignTransmissionAuthority(
          value,
          signal
        );
    }
  };
}

test("valid persisted campaign returns frozen authority", async () => {
  const f = fixture();
  const result = await f.run();

  assert.ok(result);
  assert.equal(Object.isFrozen(result), true);

  for (const key of Object.keys(input)) {
    assert.equal(result[key], input[key]);
  }

  assert.equal(f.calls.length, 1);

  assert.deepEqual(f.calls[0].slice(0, 3), [
    input.memberId,
    input.recipientEmail,
    input.registrationClaimId
  ]);
});

test("authority validation accepts canonical evidence", () => {
  assert.equal(fixture().validate(input), true);
});

test("disabled execution prevents persisted reads", async () => {
  const f = fixture({ enabled: false });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 0);
});

test("disabled execution after read rejects authority", async () => {
  const f = fixture({
    afterRead(disable) {
      disable();
    }
  });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 1);
});

for (const value of [
  null, false, true, 123, "", [], {}
]) {
  test("malformed authority rejected: " + String(value), async () => {
    const f = fixture();

    assert.equal(f.validate(value), false);
    assert.equal(await f.run(value), null);
    assert.equal(f.calls.length, 0);
  });
}

for (const field of [
  "campaignRequestId",
  "authorityGeneration",
  "registrationClaimId",
  "adminUserId",
  "approvalId",
  "memberId",
  "recipientEmail"
]) {
  test("missing authority field: " + field, async () => {
    const f = fixture();
    const value = { ...input };

    delete value[field];

    assert.equal(await f.run(value), null);
    assert.equal(f.calls.length, 0);
  });
}

for (const field of [
  "campaignRequestId",
  "authorityGeneration",
  "registrationClaimId"
]) {
  for (const value of [
    null, "", 123, "invalid",
    "00000000-0000-0000-0000-000000000000",
    "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"
  ]) {
    test(
      "invalid " + field + ": " + String(value),
      async () => {
        const f = fixture();

        assert.equal(
          await f.run({ ...input, [field]: value }),
          null
        );

        assert.equal(f.calls.length, 0);
      }
    );
  }
}

for (const patch of [
  { campaignRequestId: authorityGeneration },
  { campaignRequestId: registrationClaimId },
  { authorityGeneration: registrationClaimId }
]) {
  test("authority identity collision rejected: " +
    Object.keys(patch)[0] + Object.values(patch)[0],
    async () => {
      const f = fixture();

      assert.equal(await f.run({ ...input, ...patch }), null);
      assert.equal(f.calls.length, 0);
    }
  );
}

for (const field of ["adminUserId", "memberId"]) {
  for (const value of [
    null, true, 0, -1, 1.5, "7",
    NaN, Infinity, Number.MAX_SAFE_INTEGER + 1
  ]) {
    test(
      "invalid " + field + ": " + String(value),
      async () => {
        const f = fixture();

        assert.equal(
          await f.run({ ...input, [field]: value }),
          null
        );

        assert.equal(f.calls.length, 0);
      }
    );
  }
}

test("administrator exceeds permitted range", async () => {
  const f = fixture();

  assert.equal(
    await f.run({ ...input, adminUserId: 2147483648 }),
    null
  );

  assert.equal(f.calls.length, 0);
});

for (const approvalId of [
  "", null, "individual-approval",
  "standing-" + otherId
]) {
  test("invalid approval binding: " + approvalId, async () => {
    const f = fixture();

    assert.equal(
      await f.run({ ...input, approvalId }),
      null
    );

    assert.equal(f.calls.length, 0);
  });
}

for (const [label, recipientEmail] of [
  ["null", null],
  ["numeric", 123],
  ["empty", ""],
  ["malformed", "invalid"],
  ["uppercase", "Member@example.test"],
  ["whitespace", " member@example.test"],
  ["header injection", "member@example.test\r\n"],
  ["control character", "member\x00@example.test"],
  ["multiple recipients", "a@example.test,b@example.test"],
  ["semicolon", "a;b@example.test"],
  ["angle bracket", "<member@example.test>"],
  ["oversized", "a".repeat(255)]
]) {
  test("invalid recipient: " + label, async () => {
    const f = fixture();

    assert.equal(
      await f.run({ ...input, recipientEmail }),
      null
    );

    assert.equal(f.calls.length, 0);
  });
}

for (const value of [null, undefined, {}, [], false, 123]) {
  test("missing or malformed persisted evidence: " +
    String(value), async () => {
      const f = fixture({ persisted: value });

      assert.equal(await f.run(), null);
      assert.equal(f.calls.length, 1);
    }
  );
}

for (const [field, value] of [
  ["campaignRequestId", otherId],
  ["authorityGeneration", otherId],
  ["claimId", otherId],
  ["authorizedBy", 2],
  ["memberId", 8],
  ["recipientEmail", "other@example.test"]
]) {
  test("substituted persisted " + field + " rejected", async () => {
    const f = fixture({
      persisted: { ...persisted, [field]: value }
    });

    assert.equal(await f.run(), null);
    assert.equal(f.calls.length, 1);
  });

  test("missing persisted " + field + " rejected", async () => {
    const value = { ...persisted };

    delete value[field];

    const f = fixture({ persisted: value });

    assert.equal(await f.run(), null);
  });
}

test("caller cannot substitute campaign during verification", async () => {
  const mutable = { ...input };

  const f = fixture({
    afterRead() {
      mutable.campaignRequestId = otherId;
      mutable.adminUserId = 2;
      mutable.recipientEmail = "other@example.test";
    }
  });

  const result = await f.run(mutable);

  assert.ok(result);
  assert.equal(result.campaignRequestId, campaignRequestId);
  assert.equal(result.adminUserId, 1);
  assert.equal(result.recipientEmail, input.recipientEmail);
  assert.equal(Object.isFrozen(result), true);
});

test("storage failure propagates without retry", async () => {
  const f = fixture({
    error: new Error("Storage unavailable")
  });

  await assert.rejects(
    () => f.run(),
    /Storage unavailable/
  );

  assert.equal(f.calls.length, 1);
});

test("pre-cancelled authority prevents storage access", async () => {
  const controller = new AbortController();

  controller.abort();

  const f = fixture();

  await assert.rejects(
    () => f.run(input, controller.signal)
  );

  assert.equal(f.calls.length, 0);
});

test("cancellation after persisted read denies authority", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterRead() {
      controller.abort();
    }
  });

  await assert.rejects(
    () => f.run(input, controller.signal)
  );

  assert.equal(f.calls.length, 1);
});

test("cancellation signal reaches persisted revalidation", async () => {
  const controller = new AbortController();
  const f = fixture();

  assert.ok(await f.run(input, controller.signal));

  assert.equal(f.calls[0][3], controller.signal);
});

test("adapter has no transmission or reservation side effects", () => {
  assert.doesNotMatch(
    source,
    /\b(fetch|reserveSkipperSend|executeAutomaticSkipperRegistration)\s*\(/
  );
});

test("adapter has no pilot or legacy authorization fallback", () => {
  assert.doesNotMatch(
    source,
    /getActiveSkipperPilotAuthorization|revalidateAutonomousRegistrationClaim/
  );
});
