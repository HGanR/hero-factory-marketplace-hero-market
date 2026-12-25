import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createWorkforceTransactionHandoff,
} from "./workforce-transaction-handoff";

test("initial state is verified without mutation authority", () => {
  const handoff =
    createWorkforceTransactionHandoff(() => {});

  assert.equal(handoff.getState(), "verified");
  assert.equal(handoff.mutationAuthorized, false);
  assert.equal(handoff.operationalAuthority, false);
});

test("handoff transfers ownership exactly once", () => {
  const handoff =
    createWorkforceTransactionHandoff(() => {});

  assert.ok(handoff.handoff());
  assert.equal(handoff.getState(), "handed-off");
  assert.equal(handoff.handoff(), null);
});

test("verification owner cannot retire transferred ownership", () => {
  let cleanup = 0;

  const handoff =
    createWorkforceTransactionHandoff(() => {
      cleanup++;
    });

  const owner = handoff.handoff();

  assert.ok(owner);
  assert.equal(handoff.retire(), false);
  assert.equal(cleanup, 0);

  assert.equal(owner.retire(), true);
  assert.equal(cleanup, 1);
});

test("transaction owner retires exactly once", () => {
  let cleanup = 0;

  const handoff =
    createWorkforceTransactionHandoff(() => {
      cleanup++;
    });

  const owner = handoff.handoff();

  assert.ok(owner);
  assert.equal(owner.retire(), true);
  assert.equal(owner.retire(), false);
  assert.equal(handoff.retire(), false);
  assert.equal(handoff.handoff(), null);
  assert.equal(handoff.getState(), "retired");
  assert.equal(cleanup, 1);
});

test("verification retirement prevents subsequent handoff", () => {
  let cleanup = 0;

  const handoff =
    createWorkforceTransactionHandoff(() => {
      cleanup++;
    });

  assert.equal(handoff.retire(), true);
  assert.equal(handoff.retire(), false);
  assert.equal(handoff.handoff(), null);
  assert.equal(handoff.getState(), "retired");
  assert.equal(cleanup, 1);
});

test("ownership objects are immutable", () => {
  const handoff =
    createWorkforceTransactionHandoff(() => {});

  assert.ok(Object.isFrozen(handoff));

  const owner = handoff.handoff();

  assert.ok(owner);
  assert.ok(Object.isFrozen(owner));
});

test("transaction ownership grants no mutation authority", () => {
  const handoff =
    createWorkforceTransactionHandoff(() => {});

  const owner = handoff.handoff();

  assert.ok(owner);
  assert.equal(owner.operationalAuthority, false);
  assert.equal(owner.mutationAuthorized, false);

  assert.deepEqual(
    Object.keys(owner).sort(),
    [
      "retire",
      "operationalAuthority",
      "mutationAuthorized",
    ].sort()
  );
});

test("handoff exposes no raw connection or SQL interface", () => {
  const handoff =
    createWorkforceTransactionHandoff(() => {});

  assert.deepEqual(
    Object.keys(handoff).sort(),
    [
      "getState",
      "handoff",
      "retire",
      "operationalAuthority",
      "mutationAuthorized",
    ].sort()
  );
});

test("cleanup failure remains terminal and sanitized", () => {
  let cleanup = 0;

  const handoff =
    createWorkforceTransactionHandoff(() => {
      cleanup++;
      throw new Error("sensitive driver details");
    });

  assert.equal(handoff.retire(), false);
  assert.equal(handoff.getState(), "retired");
  assert.equal(handoff.handoff(), null);
  assert.equal(handoff.retire(), false);
  assert.equal(cleanup, 1);
});

test("transferred cleanup failure cannot restore ownership", () => {
  const handoff =
    createWorkforceTransactionHandoff(() => {
      throw new Error("sensitive driver details");
    });

  const owner = handoff.handoff();

  assert.ok(owner);
  assert.equal(owner.retire(), false);
  assert.equal(handoff.getState(), "retired");
  assert.equal(handoff.handoff(), null);
  assert.equal(owner.retire(), false);
});

test("recursive cleanup cannot acquire ownership", () => {
  let cleanup = 0;

  const handoff =
    createWorkforceTransactionHandoff(() => {
      cleanup++;
      assert.equal(handoff.getState(), "retired");
      assert.equal(handoff.handoff(), null);
      assert.equal(handoff.retire(), false);
    });

  assert.equal(handoff.retire(), true);
  assert.equal(cleanup, 1);
});

test("recursive transaction retirement is rejected", () => {
  let cleanup = 0;

  const handoff =
    createWorkforceTransactionHandoff(() => {
      cleanup++;
      assert.equal(owner?.retire(), false);
      assert.equal(handoff.handoff(), null);
    });

  const owner = handoff.handoff();

  assert.ok(owner);
  assert.equal(owner.retire(), true);
  assert.equal(cleanup, 1);
});

test("concurrent requests obtain only one ownership capability", async () => {
  const handoff =
    createWorkforceTransactionHandoff(() => {});

  const results = await Promise.all(
    Array.from(
      { length: 25 },
      async () => handoff.handoff()
    )
  );

  assert.equal(
    results.filter(Boolean).length,
    1
  );

  assert.equal(
    results.filter(value => value === null).length,
    24
  );
});

test("independent handoffs preserve separate ownership", () => {
  let firstCleanup = 0;
  let secondCleanup = 0;

  const first =
    createWorkforceTransactionHandoff(() => {
      firstCleanup++;
    });

  const second =
    createWorkforceTransactionHandoff(() => {
      secondCleanup++;
    });

  const firstOwner = first.handoff();
  const secondOwner = second.handoff();

  assert.ok(firstOwner);
  assert.ok(secondOwner);

  assert.equal(firstOwner.retire(), true);
  assert.equal(firstCleanup, 1);
  assert.equal(secondCleanup, 0);
  assert.equal(second.getState(), "handed-off");

  assert.equal(secondOwner.retire(), true);
  assert.equal(secondCleanup, 1);
});

test("invalid cleanup callback fails closed", () => {
  assert.throws(
    () => createWorkforceTransactionHandoff(
      null as unknown as () => void
    ),
    {
      message: "Workforce handoff unavailable.",
    }
  );
});
