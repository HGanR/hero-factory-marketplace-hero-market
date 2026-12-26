const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const campaignRunId =
  "55555555-5555-4555-8555-555555555555";

const campaignRequestId =
  "22222222-2222-4222-8222-222222222222";

const authorityGeneration =
  "11111111-1111-4111-8111-111111111111";

const registrationClaimId =
  "33333333-3333-4333-8333-333333333333";

const otherId =
  "44444444-4444-4444-8444-444444444444";

const input = Object.freeze({
  campaignRunId,
  campaignRequestId,
  authorityGeneration,
  registrationClaimId,
  adminUserId: 1,
  approvalId: "standing-" + registrationClaimId,
  memberId: 7,
  recipientEmail: "member@example.test"
});

const persisted = Object.freeze({
  campaignRunId,
  campaignRequestId,
  authorityGeneration,
  claimId: registrationClaimId,
  authorizedBy: 1,
  memberId: 7,
  recipientEmail: input.recipientEmail
});

const root = path.join(
  __dirname,
  "../../src/lib/executive-agent"
);

function loadModule(name, deps) {
  const filename = path.join(root, name + ".ts");

  const code = ts.transpileModule(
    fs.readFileSync(filename, "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022
      }
    }
  ).outputText;

  const module = { exports: {} };

  const run = vm.runInThisContext(
    "(function(require,module,exports){" +
    code + "\n})",
    { filename }
  );

  run(
    id => {
      if (!Object.hasOwn(deps, id)) {
        throw new Error("Unexpected dependency: " + id);
      }

      return deps[id];
    },
    module,
    module.exports
  );

  return module.exports;
}

function fixture(options = {}) {
  const calls = [];
  let enabled = options.enabled !== false;

  const generation = loadModule(
    "skipper-authority-generation",
    {
      "server-only": {},
      "node:crypto": require("node:crypto")
    }
  );

  const deps = {
    "server-only": {},

    "./skipper-authority-generation": generation,

    "./skipper-campaign-registration-claim": {
      campaignRegistrationEnabled: () => enabled
    },

    "./skipper-campaign-claim-revalidation": {
      revalidateSkipperCampaignClaim: async (...args) => {
        calls.push(args);

        if (options.error) throw options.error;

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

  const historical = loadModule(
    "skipper-campaign-transmission-authority",
    deps
  );

  const active = loadModule(
    "skipper-campaign-active-transmission-authority",
    {
      ...deps,
      "./skipper-campaign-transmission-authority":
        historical
    }
  );

  return {
    calls,
    historical,

    validate:
      active.isSkipperCampaignActiveTransmissionAuthority,

    run(value = input, signal) {
      return active
        .verifySkipperCampaignActiveTransmissionAuthority(
          value,
          signal
        );
    }
  };
}

test("valid active authority returns exact frozen receipt", async () => {
  const f = fixture();

  const result = await f.run();

  assert.ok(result);
  assert.equal(Object.isFrozen(result), true);
  assert.deepEqual(result, input);

  assert.equal(f.calls.length, 1);

  assert.deepEqual(f.calls[0].slice(0, 3), [
    input.memberId,
    input.recipientEmail,
    registrationClaimId
  ]);
});

test("canonical active authority passes validation", () => {
  assert.equal(fixture().validate(input), true);
});

test("null prototype evidence is accepted", async () => {
  const value = Object.assign(
    Object.create(null),
    input
  );

  assert.deepEqual(await fixture().run(value), input);
});

test("historical evidence remains valid without execution identity", () => {
  const f = fixture();

  const historical = { ...input };

  delete historical.campaignRunId;

  assert.equal(
    f.historical.isSkipperCampaignTransmissionAuthority(
      historical
    ),
    true
  );

  assert.equal(f.validate(historical), false);
});

for (const field of Object.keys(input)) {
  test("missing active authority field: " + field, async () => {
    const f = fixture();
    const value = { ...input };

    delete value[field];

    assert.equal(f.validate(value), false);
    assert.equal(await f.run(value), null);
    assert.equal(f.calls.length, 0);
  });
}

for (const value of [
  null,
  "",
  false,
  true,
  123,
  [],
  {},
  "invalid",
  "00000000-0000-0000-0000-000000000000",
  "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA",
  campaignRequestId,
  authorityGeneration,
  registrationClaimId
]) {
  test("invalid execution identity: " + String(value), async () => {
    const f = fixture();

    const authority = {
      ...input,
      campaignRunId: value
    };

    assert.equal(f.validate(authority), false);
    assert.equal(await f.run(authority), null);
    assert.equal(f.calls.length, 0);
  });
}

for (const value of [
  null, false, true, 123, "", [], {}
]) {
  test("malformed authority: " + String(value), async () => {
    const f = fixture();

    assert.equal(f.validate(value), false);
    assert.equal(await f.run(value), null);
    assert.equal(f.calls.length, 0);
  });
}

test("unexpected authority fields are rejected", async () => {
  const f = fixture();

  const value = {
    ...input,
    transmissionAuthorized: true
  };

  assert.equal(await f.run(value), null);
  assert.equal(f.calls.length, 0);
});

test("symbol authority fields are rejected", async () => {
  const f = fixture();

  const value = {
    ...input,
    [Symbol("extra")]: true
  };

  assert.equal(await f.run(value), null);
  assert.equal(f.calls.length, 0);
});

test("inherited authority fields are rejected", async () => {
  const f = fixture();

  const value = Object.create(input);

  assert.equal(await f.run(value), null);
  assert.equal(f.calls.length, 0);
});

for (const field of Object.keys(input)) {
  test("accessor field rejected without invocation: " + field, async () => {
    const f = fixture();

    let invoked = false;

    const value = { ...input };

    Object.defineProperty(value, field, {
      enumerable: true,
      get() {
        invoked = true;
        return input[field];
      }
    });

    assert.equal(await f.run(value), null);
    assert.equal(invoked, false);
    assert.equal(f.calls.length, 0);
  });

  test("hidden authority field rejected: " + field, async () => {
    const f = fixture();

    const value = { ...input };

    Object.defineProperty(value, field, {
      enumerable: false,
      value: input[field]
    });

    assert.equal(await f.run(value), null);
    assert.equal(f.calls.length, 0);
  });
}

for (const patch of [
  { campaignRunId: otherId },
  { campaignRunId: null },
  { campaignRunId: undefined },
  { campaignRequestId: otherId },
  { authorityGeneration: otherId },
  { claimId: otherId },
  { authorizedBy: 2 },
  { memberId: 8 },
  { recipientEmail: "other@example.test" }
]) {
  test("persisted identity mismatch: " +
    JSON.stringify(patch), async () => {
      const f = fixture({
        persisted: {
          ...persisted,
          ...patch
        }
      });

      assert.equal(await f.run(), null);
      assert.equal(f.calls.length, 1);
    }
  );
}

test("historical unbound claim cannot authorize transmission", async () => {
  const value = { ...persisted };

  delete value.campaignRunId;

  const f = fixture({ persisted: value });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 1);
});

test("caller execution substitution is rejected", async () => {
  const f = fixture();

  assert.equal(
    await f.run({
      ...input,
      campaignRunId: otherId
    }),
    null
  );

  assert.equal(f.calls.length, 1);
});

test("missing persisted claim prevents authority", async () => {
  const f = fixture({ persisted: null });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 1);
});

test("disabled execution prevents persisted reads", async () => {
  const f = fixture({ enabled: false });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 0);
});

test("execution disabled during read prevents authority", async () => {
  const f = fixture({
    afterRead(disable) {
      disable();
    }
  });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 1);
});

test("caller mutation cannot substitute reviewed authority", async () => {
  const value = { ...input };

  const f = fixture({
    afterRead() {
      value.campaignRunId = otherId;
      value.adminUserId = 2;
    }
  });

  const result = await f.run(value);

  assert.deepEqual(result, input);
  assert.equal(Object.isFrozen(result), true);
});

test("storage failure is propagated without retry", async () => {
  const f = fixture({
    error: new Error("Storage unavailable")
  });

  await assert.rejects(
    () => f.run(),
    /Storage unavailable/
  );

  assert.equal(f.calls.length, 1);
});

test("pre-cancelled request prevents storage access", async () => {
  const controller = new AbortController();

  controller.abort();

  const f = fixture();

  await assert.rejects(
    () => f.run(input, controller.signal)
  );

  assert.equal(f.calls.length, 0);
});

test("cancellation during read prevents authority", async () => {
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

test("cancellation signal reaches persisted verification", async () => {
  const controller = new AbortController();

  const f = fixture();

  assert.ok(await f.run(input, controller.signal));

  assert.equal(
    f.calls[0][3],
    controller.signal
  );
});

test("active authority adapter has no execution side effects", () => {
  const source = fs.readFileSync(
    path.join(
      root,
      "skipper-campaign-active-transmission-authority.ts"
    ),
    "utf8"
  );

  for (const forbidden of [
    /fetch\s*\(/,
    /reserveSkipperSend\s*\(/,
    /withSkipperCommercialDb\s*\(/,
    /transaction\.execute\s*\(/,
    /\bUPDATE\s+/,
    /\bINSERT\s+/,
    /\bDELETE FROM\s+/
  ]) {
    assert.doesNotMatch(source, forbidden);
  }
});
