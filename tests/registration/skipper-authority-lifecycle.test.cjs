const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

/*
 * Reuse the existing engine fixtures without
 * registering their individual test cases again.
 */
function loadFixture(filename, exports) {
  const source = fs.readFileSync(
    path.join(__dirname, filename),
    "utf8"
  );

  const boundary = source.indexOf("\ntest(");

  assert.ok(boundary > 0);

  return new Function(
    "require",
    "__dirname",
    source.slice(0, boundary) +
      "\nreturn {" + exports + "};"
  )(require, __dirname);
}

const governance = loadFixture(
  "skipper-autonomous-governance.test.cjs",
  "fixture, input, now"
);

const standing = loadFixture(
  "skipper-standing-authorization.test.cjs",
  "fixture"
);

const registration = "registration_outreach";
const incoming = "incoming_reply";
const email = "member@example.test";

function lifecycle() {
  const records = new Map();
  const history = [];
  const env = {};

  let consent = true;

  async function change(
    action,
    workflow = registration,
    options = {}
  ) {
    const previous = records.get(workflow);

    const request = {
      ...governance.input,
      expectedAuthorityGeneration:
        previous?.authorityGeneration ?? null,
      workflow,
      action
    };

    if (action !== "grant") {
      delete request.durationHours;
    }

    /*
     * Use one generation for both the mutation
     * and its simulated database readback.
     */
    const nextGeneration = randomUUID();

    const tx = governance.fixture({
      previous: previous ? [previous] : [],
      generatedGeneration: nextGeneration,
      readbackGeneration: nextGeneration,
      ...options
    });

    let result;

    try {
      result = await tx.runRaw(request);
    } catch (error) {
      assert.equal(tx.state.committed, false);
      assert.equal(tx.state.rolledBack, true);
      throw error;
    }

    assert.equal(tx.state.committed, true);

    assert.equal(
      result.authorization.authorityGeneration,
      nextGeneration
    );

    const persisted = {
      ...result.authorization,
      databaseNow: governance.now
    };

    records.set(workflow, persisted);

    history.push({
      action,
      workflow,
      previous: previous?.authorityGeneration ?? null,
      current: persisted.authorityGeneration
    });

    return persisted.authorityGeneration;
  }

  function reader(workflow) {
    const row = records.get(workflow);

    /*
     * Simulate the standing SQL eligibility
     * predicates using committed governance state.
     */
    const eligible =
      consent &&
      row &&
      row.authorizedBy === 1 &&
      row.authorizedAfter <= governance.now &&
      row.expiresAfter > governance.now &&
      row.suspendedAfter === null &&
      row.revokedAfter === null;

    return standing.fixture({
      env,
      rows: eligible ? [{
        authorityGeneration: row.authorityGeneration,
        authorizedBy: row.authorizedBy,
        authorizedAfter: row.authorizedAfter,
        enrolledAfter: governance.now - 30
      }] : []
    });
  }

  return {
    change,
    records,
    history,
    env,

    setConsent(value) {
      consent = value;
    },

    async active(workflow = registration) {
      return reader(workflow).run(
        workflow,
        7,
        email
      );
    },

    async revalidate(generation) {
      return reader(registration)
        .revalidate(generation);
    }
  };
}

test("complete lifecycle permanently invalidates obsolete claims", async () => {
  const h = lifecycle();

  const a = await h.change("grant");

  assert.equal(
    (await h.revalidate(a)).authorityGeneration,
    a
  );

  const b = await h.change("suspend");

  assert.equal(await h.active(), null);
  assert.equal(await h.revalidate(a), null);
  assert.equal(await h.revalidate(b), null);

  const c = await h.change("resume");

  assert.equal(
    (await h.revalidate(c)).authorityGeneration,
    c
  );

  for (const obsolete of [a, b]) {
    assert.equal(
      await h.revalidate(obsolete),
      null
    );
  }

  const d = await h.change("revoke");

  assert.equal(await h.active(), null);

  for (const obsolete of [a, b, c, d]) {
    assert.equal(
      await h.revalidate(obsolete),
      null
    );
  }

  const e = await h.change("grant");

  assert.equal(
    (await h.revalidate(e)).authorityGeneration,
    e
  );

  for (const obsolete of [a, b, c, d]) {
    assert.equal(
      await h.revalidate(obsolete),
      null
    );
  }

  assert.equal(
    new Set([a, b, c, d, e]).size,
    5
  );

  assert.equal(h.history.length, 5);

  for (let i = 1; i < h.history.length; i++) {
    assert.equal(
      h.history[i].previous,
      h.history[i - 1].current
    );
  }
});

test("failed governance transaction preserves committed authority", async () => {
  const h = lifecycle();

  const original = await h.change("grant");

  await assert.rejects(
    h.change("suspend", registration, {
      failAt: 4
    })
  );

  assert.equal(
    h.records.get(registration).authorityGeneration,
    original
  );

  assert.equal(h.history.length, 1);

  assert.equal(
    (await h.revalidate(original)).authorityGeneration,
    original
  );
});

test("governance changes remain isolated by workflow", async () => {
  const h = lifecycle();

  const registrationGeneration =
    await h.change("grant", registration);

  const incomingGeneration =
    await h.change("grant", incoming);

  assert.notEqual(
    registrationGeneration,
    incomingGeneration
  );

  await h.change("revoke", registration);

  assert.equal(
    await h.active(registration),
    null
  );

  assert.equal(
    (await h.active(incoming)).authorityGeneration,
    incomingGeneration
  );

  assert.equal(
    await h.revalidate(registrationGeneration),
    null
  );
});

test("current generation cannot override consent or disabled execution", async () => {
  const h = lifecycle();

  const generation = await h.change("grant");

  assert.ok(await h.revalidate(generation));

  h.setConsent(false);

  assert.equal(
    await h.revalidate(generation),
    null
  );

  h.setConsent(true);

  for (const flag of [
    "SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED",
    "SKIPPER_AUTONOMOUS_CORRESPONDENCE_ENABLED",
    "SKIPPER_EMAIL_VERIFICATION_ENABLED"
  ]) {
    h.env[flag] = "false";

    assert.equal(
      await h.revalidate(generation),
      null
    );

    delete h.env[flag];
  }

  assert.ok(await h.revalidate(generation));
});
