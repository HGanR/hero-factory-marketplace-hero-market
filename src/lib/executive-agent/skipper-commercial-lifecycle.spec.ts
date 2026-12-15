import { test } from "node:test";
import assert from "node:assert/strict";

import {
  executeSkipperCommercialCycle,
} from "./skipper-commercial-orchestrator";

import {
  advanceSkipperCommercialPagination,
} from "./skipper-commercial-pagination";

type CycleDeps = Parameters<
  typeof executeSkipperCommercialCycle
>[0];

function fixture(overrides: Partial<CycleDeps> = {}) {
  const events: string[] = [];
  const controller = new AbortController();

  const deps: CycleDeps = {
    signal: controller.signal,

    assertOwnership: async () => {},

    recordStage: async stage => {
      events.push(stage);
    },

    synchronize: async () => ({
      processed: 2,
      nextPageToken: null,
    }),

    registration: async () => ({
      sent: 1,
      review: 0,
    }),

    replies: async () => ({
      sent: 1,
      review: 0,
      errors: 0,
    }),

    ...overrides,
  };

  return { deps, events, controller };
}

test("complete commercial lifecycle", async () => {
  const { deps, events } = fixture();
  const result = await executeSkipperCommercialCycle(deps);

  assert.equal(result.status, "completed");
  assert.equal(result.synchronizedCount, 2);
  assert.equal(result.registrationSentCount, 1);
  assert.equal(result.replySentCount, 1);

  assert.deepEqual(events, [
    "incoming_sync",
    "registration_outreach",
    "incoming_replies",
    "finalizing",
  ]);
});

test("incomplete inbox scan blocks outbound workers", async () => {
  const { deps, events } = fixture({
    synchronize: async () => ({
      processed: 5,
      nextPageToken: "next-page",
    }),
    registration: async () => {
      assert.fail("Registration must not execute");
    },
    replies: async () => {
      assert.fail("Replies must not execute");
    },
  });

  const result = await executeSkipperCommercialCycle(deps);

  assert.equal(result.status, "deferred");
  assert.equal(result.registrationSentCount, 0);
  assert.equal(result.replySentCount, 0);
  assert.deepEqual(events, ["incoming_sync"]);
});

test("ownership loss prevents worker execution", async () => {
  const { deps, events } = fixture({
    assertOwnership: async () => {
      throw new Error("Ownership lost");
    },
    synchronize: async () => {
      assert.fail("Synchronization must not execute");
    },
  });

  const result = await executeSkipperCommercialCycle(deps);

  assert.equal(result.status, "review");
  assert.equal(result.outcomeCode, "EXECUTION_INTERRUPTED");
  assert.deepEqual(events, []);
});

test("pre-cancelled execution enters review", async () => {
  const { deps, controller, events } = fixture();

  controller.abort();

  const result = await executeSkipperCommercialCycle(deps);

  assert.equal(result.status, "review");
  assert.equal(result.outcomeCode, "EXECUTION_CANCELLED");
  assert.deepEqual(events, []);
});

test("uncertain registration blocks reply worker", async () => {
  const { deps } = fixture({
    registration: async () => ({
      sent: 0,
      review: 1,
    }),
    replies: async () => {
      assert.fail("Replies must not execute");
    },
  });

  const result = await executeSkipperCommercialCycle(deps);

  assert.equal(result.status, "review");
  assert.equal(
    result.outcomeCode,
    "REGISTRATION_REVIEW_REQUIRED"
  );
});

test("reply worker errors require reconciliation", async () => {
  const { deps } = fixture({
    replies: async () => ({
      sent: 0,
      review: 0,
      errors: 1,
    }),
  });

  const result = await executeSkipperCommercialCycle(deps);

  assert.equal(result.status, "review");
  assert.equal(result.outcomeCode, "REPLY_REVIEW_REQUIRED");
});

test("database counter overflow fails closed", async () => {
  const { deps } = fixture({
    synchronize: async () => ({
      processed: 4294967296,
      nextPageToken: null,
    }),
  });

  const result = await executeSkipperCommercialCycle(deps);

  assert.equal(result.status, "review");
  assert.equal(result.synchronizedCount, 0);
});

test("pagination persists and resumes the next page", async () => {
  const signal = new AbortController().signal;

  let persisted = {
    nextPageToken: null as string | null,
    pagesProcessed: 0,
    messagesProcessed: 0,
  };

  const deps = {
    signal,
    assertOwnership: async () => {},
    synchronize: async (token: string | undefined) => ({
      processed: token ? 2 : 5,
      nextPageToken: token ? null : "page-two",
    }),
    persist: async (next: typeof persisted) => {
      persisted = next;
    },
  };

  const first = await advanceSkipperCommercialPagination(
    persisted, deps
  );

  assert.equal(first.complete, false);
  assert.equal(persisted.nextPageToken, "page-two");

  const second = await advanceSkipperCommercialPagination(
    persisted, deps
  );

  assert.equal(second.complete, true);
  assert.equal(persisted.pagesProcessed, 2);
  assert.equal(persisted.messagesProcessed, 7);
});

test("repeated pagination token is rejected", async () => {
  await assert.rejects(
    advanceSkipperCommercialPagination(
      {
        nextPageToken: "same-page",
        pagesProcessed: 1,
        messagesProcessed: 5,
      },
      {
        signal: new AbortController().signal,
        assertOwnership: async () => {},
        synchronize: async () => ({
          processed: 5,
          nextPageToken: "same-page",
        }),
        persist: async () => {
          assert.fail("Invalid page must not persist");
        },
      }
    ),
    /did not advance/
  );
});

test("checkpoint persistence failure prevents completion", async () => {
  await assert.rejects(
    advanceSkipperCommercialPagination(
      {
        nextPageToken: null,
        pagesProcessed: 0,
        messagesProcessed: 0,
      },
      {
        signal: new AbortController().signal,
        assertOwnership: async () => {},
        synchronize: async () => ({
          processed: 1,
          nextPageToken: null,
        }),
        persist: async () => {
          throw new Error("Checkpoint unavailable");
        },
      }
    ),
    /Checkpoint unavailable/
  );
});

test("cancelled synchronization cannot persist checkpoint", async () => {
  const controller = new AbortController();

  await assert.rejects(
    advanceSkipperCommercialPagination(
      {
        nextPageToken: null,
        pagesProcessed: 0,
        messagesProcessed: 0,
      },
      {
        signal: controller.signal,
        assertOwnership: async () => {},
        synchronize: async () => {
          controller.abort();
          return {
            processed: 1,
            nextPageToken: null,
          };
        },
        persist: async () => {
          assert.fail("Cancelled page must not persist");
        },
      }
    )
  );
});
