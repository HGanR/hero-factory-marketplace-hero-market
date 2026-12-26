const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const runId =
  "55555555-5555-4555-8555-555555555555";

const campaignRequestId =
  "22222222-2222-4222-8222-222222222222";

const generation =
  "11111111-1111-4111-8111-111111111111";

const otherId =
  "44444444-4444-4444-8444-444444444444";

const selected = Object.freeze({
  status: "selected",
  campaignRunId: runId,
  campaignRequestId,
  authorityGeneration: generation,
  authorizedBy: 1,
  selectionOnly: true,
  transmissionAuthorized: false,
  recoveryAuthorized: false,
  ownershipReleaseAllowed: false
});

const delivered = Object.freeze({
  discovered: 3,
  blocked: 1,
  sent: 1,
  review: 0
});

const source = fs.readFileSync(
  path.join(
    __dirname,
    "../../src/lib/executive-agent/",
    "skipper-campaign-registration-stage.ts"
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
  const events = [];
  const selectionCalls = [];
  const deliveryCalls = [];

  let enabled = options.enabled !== false;

  const env = {
    SKIPPER_PENDING_CAMPAIGN_EXECUTION_ENABLED: "true",
    SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED: "true",
    ...options.env
  };

  function checkpoint(stage) {
    options.checkpoint?.(stage, {
      env,
      disable() {
        enabled = false;
      }
    });
  }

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

    "./skipper-campaign-active-registration-selection": {
      async selectSkipperActiveRegistrationCampaign(
        ...args
      ) {
        selectionCalls.push(args);
        events.push("selection");

        if (options.selectionError) {
          throw options.selectionError;
        }

        checkpoint("selection");

        return Object.hasOwn(options, "selection")
          ? options.selection
          : selected;
      }
    },

    "./skipper-campaign-registration-delivery": {
      async deliverSkipperCampaignRegistration(
        ...args
      ) {
        deliveryCalls.push(args);
        events.push("delivery");

        if (options.deliveryError) {
          throw options.deliveryError;
        }

        checkpoint("delivery");

        return Object.hasOwn(options, "delivery")
          ? options.delivery
          : delivered;
      }
    }
  };

  const module = { exports: {} };

  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    process: { env },

    fetch() {
      throw new Error("Unexpected network request");
    },

    require(id) {
      if (!Object.hasOwn(deps, id)) {
        throw new Error("Unexpected dependency: " + id);
      }

      return deps[id];
    }
  });

  return {
    events,
    selectionCalls,
    deliveryCalls,

    mode() {
      return module.exports
        .readSkipperCommercialExecutionMode();
    },

    run(...args) {
      return module.exports
        .runSkipperCampaignRegistrationStage(
          ...(args.length ? args : [runId])
        );
    }
  };
}

function assertReview(result) {
  assert.equal(result.status, "review");
  assert.equal(result.review, 1);
  assert.equal(Object.isFrozen(result), true);
}

test("verified campaign reaches exactly one bound worker", async () => {
  const f = fixture();

  const result = await f.run();

  assert.equal(result.status, "completed");
  assert.equal(result.discovered, 3);
  assert.equal(result.blocked, 1);
  assert.equal(result.sent, 1);
  assert.equal(result.review, 0);
  assert.equal(Object.isFrozen(result), true);

  assert.deepEqual(
    f.events,
    ["selection", "delivery"]
  );

  assert.deepEqual(
    f.deliveryCalls[0],
    [runId, campaignRequestId, generation, 1, undefined]
  );
});

const flagValues = [
  undefined, "false", "true", "", "TRUE", "1", "invalid"
];

for (const campaign of flagValues) {
  for (const provider of flagValues) {
    test(
      "Execution mode: " + String(campaign) +
      " / " + String(provider),
      async () => {
        const f = fixture({
          env: {
            SKIPPER_PENDING_CAMPAIGN_EXECUTION_ENABLED:
              campaign,
            SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED:
              provider
          }
        });

        const off = value =>
          value === undefined || value === "false";

        const expected =
          off(campaign) && off(provider)
            ? "pilot"
            : campaign === "true" && provider === "true"
              ? "campaign"
              : "blocked";

        assert.equal(f.mode(), expected);
        assert.equal(f.events.length, 0);

        if (expected !== "campaign") {
          const result = await f.run();

          assertReview(result);
          assert.equal(result.sent, 0);
          assert.equal(f.selectionCalls.length, 0);
          assert.equal(f.deliveryCalls.length, 0);
        }
      }
    );
  }
}

test("additional campaign safety flags remain mandatory", async () => {
  const f = fixture({ enabled: false });

  assertReview(await f.run());
  assert.equal(f.events.length, 0);
});

for (const value of [
  undefined, null, "", 123, true, "invalid",
  "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"
]) {
  test("invalid scheduler identity: " + String(value), async () => {
    const f = fixture();

    assertReview(await f.run(value));
    assert.equal(f.events.length, 0);
  });
}

test("no active campaign does not invoke any worker", async () => {
  const f = fixture({
    selection: Object.freeze({
      status: "none"
    })
  });

  const result = await f.run();

  assert.equal(result.status, "none");
  assert.equal(result.sent, 0);
  assert.equal(result.review, 0);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(f.selectionCalls.length, 1);
  assert.equal(f.deliveryCalls.length, 0);
});

for (const selection of [
  null,
  undefined,
  {},
  [],
  false,
  { status: "disabled" },
  { status: "unknown" },
  { status: "none", campaignRequestId },
  { status: "selected" }
]) {
  test("invalid selection requires review", async () => {
    const f = fixture({ selection });

    assertReview(await f.run());
    assert.equal(f.deliveryCalls.length, 0);
  });
}

for (const patch of [
  { campaignRunId: otherId },
  { campaignRunId: null },
  { campaignRequestId: null },
  { campaignRequestId: "invalid" },
  { campaignRequestId: runId },
  { campaignRequestId: generation },
  { authorityGeneration: null },
  { authorityGeneration: "invalid" },
  { authorityGeneration: runId },
  { authorityGeneration: campaignRequestId },
  { authorizedBy: null },
  { authorizedBy: undefined },
  { authorizedBy: 0 },
  { authorizedBy: -1 },
  { authorizedBy: "1" },
  { authorizedBy: 1.5 },
  { authorizedBy: 2147483648 },
  { selectionOnly: false },
  { transmissionAuthorized: true },
  { recoveryAuthorized: true },
  { ownershipReleaseAllowed: true }
]) {
  test("unverified selection: " + JSON.stringify(patch), async () => {
    const f = fixture({
      selection: {
        ...selected,
        ...patch
      }
    });

    assertReview(await f.run());
    assert.equal(f.deliveryCalls.length, 0);
  });
}

test("alternative verified campaign is passed without substitution", async () => {
  const f = fixture({
    selection: {
      ...selected,
      campaignRequestId: otherId,
      authorizedBy: 2
    }
  });

  const result = await f.run();

  assert.equal(result.status, "completed");

  assert.deepEqual(
    f.deliveryCalls[0],
    [runId, otherId, generation, 2, undefined]
  );
});

test("selection storage failure prevents delivery", async () => {
  const f = fixture({
    selectionError: new Error("Storage unavailable")
  });

  const result = await f.run();

  assertReview(result);
  assert.equal(
    result.outcomeCode,
    "CAMPAIGN_SELECTION_UNAVAILABLE"
  );
  assert.equal(f.deliveryCalls.length, 0);
});

test("unknown delivery outcome requires review without retry", async () => {
  const f = fixture({
    deliveryError: new Error("Unconfirmed outcome")
  });

  const result = await f.run();

  assertReview(result);
  assert.equal(
    result.outcomeCode,
    "CAMPAIGN_WORKER_OUTCOME_UNCONFIRMED"
  );

  assert.equal(f.selectionCalls.length, 1);
  assert.equal(f.deliveryCalls.length, 1);
});

test("worker review is preserved", async () => {
  const f = fixture({
    delivery: {
      discovered: 3,
      blocked: 1,
      sent: 0,
      review: 1
    }
  });

  const result = await f.run();

  assertReview(result);

  assert.equal(
    result.outcomeCode,
    "CAMPAIGN_WORKER_REVIEW_REQUIRED"
  );

  assert.equal(result.discovered, 3);
  assert.equal(result.blocked, 1);
  assert.equal(result.sent, 0);
});

for (const delivery of [
  { discovered: 0, blocked: 0, sent: 0, review: 0 },
  { discovered: 3, blocked: 3, sent: 0, review: 0 },
  { discovered: 10, blocked: 9, sent: 1, review: 0 }
]) {
  test("bounded worker summary is accepted", async () => {
    const f = fixture({ delivery });

    const result = await f.run();

    assert.equal(result.status, "completed");

    for (const key of Object.keys(delivery)) {
      assert.equal(result[key], delivery[key]);
    }
  });
}

for (const delivery of [
  null, undefined, [], {}, false, 123,
  { ...delivered, unexpected: true },
  { ...delivered, discovered: 11 },
  { ...delivered, discovered: -1 },
  { ...delivered, discovered: "3" },
  { ...delivered, discovered: NaN },
  { ...delivered, discovered: Infinity },
  { ...delivered, blocked: 4 },
  { ...delivered, blocked: -1 },
  { ...delivered, blocked: 0.5 },
  { ...delivered, sent: 2 },
  { ...delivered, sent: true },
  { ...delivered, review: 2 },
  { ...delivered, review: 1 },
  { ...delivered, blocked: 3 },
  { ...delivered, discovered: 0 }
]) {
  test("invalid worker summary requires review", async () => {
    const f = fixture({ delivery });

    const result = await f.run();

    assertReview(result);
    assert.equal(result.sent, 0);

    assert.equal(
      result.outcomeCode,
      "CAMPAIGN_WORKER_SUMMARY_INVALID"
    );

    assert.equal(f.deliveryCalls.length, 1);
  });
}

for (const key of Object.keys(delivered)) {
  test("missing worker summary field: " + key, async () => {
    const delivery = {...delivered};
    delete delivery[key];

    const f = fixture({ delivery });

    assertReview(await f.run());
  });

  test("summary accessor is rejected without invocation: " + key, async () => {
    let invoked = false;

    const delivery = {...delivered};

    Object.defineProperty(delivery, key, {
      enumerable: true,
      get() {
        invoked = true;
        return delivered[key];
      }
    });

    const f = fixture({ delivery });

    assertReview(await f.run());
    assert.equal(invoked, false);
  });

  test("hidden worker summary field rejected: " + key, async () => {
    const delivery = {...delivered};

    Object.defineProperty(delivery, key, {
      value: delivered[key],
      enumerable: false
    });

    const f = fixture({ delivery });

    assertReview(await f.run());
  });
}

test("symbol summary field is rejected", async () => {
  const f = fixture({
    delivery: {
      ...delivered,
      [Symbol("extra")]: true
    }
  });

  assertReview(await f.run());
});

for (const stage of ["selection", "delivery"]) {
  for (const modification of [
    controls => controls.disable(),
    controls => {
      controls.env.SKIPPER_PENDING_CAMPAIGN_EXECUTION_ENABLED =
        "false";
    },
    controls => {
      controls.env.SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED =
        "false";
    },
    controls => {
      controls.env.SKIPPER_PENDING_CAMPAIGN_EXECUTION_ENABLED =
        "false";
      controls.env.SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED =
        "false";
    }
  ]) {
    test("activation change during " + stage + " requires review", async () => {
      const f = fixture({
        checkpoint(name, controls) {
          if (name === stage) {
            modification(controls);
          }
        }
      });

      const result = await f.run();

      assertReview(result);

      assert.equal(
        f.deliveryCalls.length,
        stage === "selection" ? 0 : 1
      );

      assert.equal(
        result.sent,
        stage === "selection" ? 0 : 1
      );
    });
  }
}

test("pre-cancelled execution cannot select a campaign", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(
    () => f.run(runId, controller.signal)
  );

  assert.equal(f.events.length, 0);
});

for (const stage of ["selection", "delivery"]) {
  test("cancellation during " + stage + " retains review", async () => {
    const controller = new AbortController();

    const f = fixture({
      checkpoint(name) {
        if (name === stage) controller.abort();
      }
    });

    const result = await f.run(
      runId, controller.signal
    );

    assertReview(result);

    assert.equal(
      f.deliveryCalls.length,
      stage === "selection" ? 0 : 1
    );

    assert.equal(
      result.sent,
      stage === "selection" ? 0 : 1
    );
  });
}

test("original signal reaches both selection and delivery", async () => {
  const controller = new AbortController();
  const f = fixture();

  await f.run(runId, controller.signal);

  assert.equal(
    f.selectionCalls[0][1],
    controller.signal
  );

  assert.equal(
    f.deliveryCalls[0][4],
    controller.signal
  );
});

test("registration stage has no direct execution or pilot fallback", () => {
  assert.doesNotMatch(
    source,
    /deliverAutomaticSkipperRegistrationOutreach\(|getActiveSkipperPilotAuthorization\(|fetch\(|executeSkipperCampaignSingleTransmission\(|finalizeSkipperCommercialExecution\(/
  );

  assert.equal(
    (
      source.match(
        /await deliverSkipperCampaignRegistration\(/g
      ) || []
    ).length,
    1
  );
});
