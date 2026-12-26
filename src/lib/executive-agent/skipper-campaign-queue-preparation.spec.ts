import test from "node:test";
import assert from "node:assert/strict";

import { MySqlDialect } from "drizzle-orm/mysql-core";

import {
  prepareSkipperCampaignQueue
} from "./skipper-campaign-queue-preparation";

const dialect = new MySqlDialect();

const requestId =
  "11111111-1111-4111-8111-111111111111";

const generation =
  "22222222-2222-4222-8222-222222222222";

function fixture(options: {
  count?: number;
  inserted?: number;
  responses?: Record<number, unknown>;
  failAt?: number;
  afterQuery?: (index: number) => void;
} = {}) {
  const count = options.count ?? 3;
  const inserted = options.inserted ?? count;

  const queries: {
    sql: string;
    params: unknown[];
  }[] = [];

  const responses: unknown[] = [
    [[{
      requestId,
      authorityGeneration: generation
    }], []],
    [[], []],
    [[], []],
    [{ affectedRows: count }, []],
    [[{ recipientCount: count }], []],
    [{ affectedRows: 1 }, []],
    [[{
      requestId,
      initialAuthorityGeneration: generation,
      recipientCount: count
    }], []],
    [{ affectedRows: inserted }, []],
    [{ affectedRows: count - inserted }, []],
    [[{ preparedCount: count }], []]
  ];

  const tx = {
    async execute(
      query: Parameters<typeof dialect.sqlToQuery>[0]
    ) {
      const compiled = dialect.sqlToQuery(query);
      const index = queries.length;

      queries.push(compiled);

      if (options.failAt === index) {
        throw new Error("QUEUE_STORAGE_FAILURE");
      }

      options.afterQuery?.(index);

      if (
        options.responses &&
        Object.hasOwn(options.responses, index)
      ) {
        return options.responses[index];
      }

      if (index >= responses.length) {
        throw new Error("UNEXPECTED_QUERY");
      }

      return responses[index];
    }
  };

  return { tx, queries };
}

for (const inserted of [0, 1, 2, 3]) {
  test(
    "prepares campaign with " + inserted + " missing queue rows",
    async () => {
      const { tx, queries } = fixture({ inserted });

      const receipt = await prepareSkipperCampaignQueue(
        tx, requestId, generation
      );

      assert.deepEqual(receipt, {
        requestId,
        authorityGeneration: generation,
        recipientCount: 3,
        preparedCount: 3
      });

      assert.equal(Object.isFrozen(receipt), true);
      assert.equal(queries.length, 10);
    }
  );
}

test("empty campaign performs no queue operations", async () => {
  const { tx, queries } = fixture({ count: 0 });

  const receipt = await prepareSkipperCampaignQueue(
    tx, requestId, generation
  );

  assert.deepEqual(receipt, {
    requestId,
    authorityGeneration: generation,
    recipientCount: 0,
    preparedCount: 0
  });

  assert.equal(queries.length, 7);
});

test("queue insertion preserves existing records", async () => {
  const { tx, queries } = fixture();

  await prepareSkipperCampaignQueue(
    tx, requestId, generation
  );

  const insertion = queries[7].sql;

  for (const predicate of [
    /INSERT INTO skipper_registration_outreach_queue/,
    /FROM skipper_campaign_recipients r/,
    /r\.requestId =/,
    /m\.isApproved = 0/,
    /BINARY m\.email = BINARY r\.recipientEmail/,
    /q\.memberId IS NULL/
  ]) {
    assert.match(insertion, predicate);
  }

  assert.deepEqual(queries[7].params, [requestId]);

  assert.doesNotMatch(
    insertion,
    /ON DUPLICATE KEY UPDATE/i
  );

  assert.doesNotMatch(
    insertion,
    /\bREPLACE INTO\b/i
  );

  for (const query of queries) {
    if (query !== queries[8]) {
      assert.doesNotMatch(
        query.sql,
        /\bUPDATE\s+skipper_registration_outreach_queue/i
      );
    }

    assert.doesNotMatch(
      query.sql,
      /\bDELETE\s+FROM\b/i
    );

    assert.doesNotMatch(
      query.sql,
      /INSERT INTO email_notifications/i
    );
  }
});

test("queue readback requires untouched recipient rows", async () => {
  const { tx, queries } = fixture();

  await prepareSkipperCampaignQueue(
    tx, requestId, generation
  );

  for (const predicate of [
    /r\.requestId =/,
    /m\.isApproved = 0/,
    /BINARY m\.email = BINARY r\.recipientEmail/,
    /q\.status = 'queued'/,
    /q\.claimId IS NULL/,
    /q\.reservationId IS NULL/,
    /q\.authorityGeneration IS NULL/
  ]) {
    assert.match(queries[9].sql, predicate);
  }

  assert.deepEqual(queries[9].params, [requestId]);
});

test("canonical database count strings are supported", async () => {
  const { tx } = fixture({
    responses: {
      9: [[{ preparedCount: "3" }], []]
    }
  });

  const receipt = await prepareSkipperCampaignQueue(
    tx, requestId, generation
  );

  assert.equal(receipt.preparedCount, 3);
});

for (const value of [
  undefined, null, -1, 1.5, true, "3", 4
]) {
  test(
    "rejects invalid queue insertion count: " + String(value),
    async () => {
      const { tx, queries } = fixture({
        responses: {
          7: [{ affectedRows: value }, []]
        }
      });

      await assert.rejects(
        prepareSkipperCampaignQueue(
          tx, requestId, generation
        ),
        /CAMPAIGN_QUEUE_INSERT_UNCONFIRMED/
      );

      assert.equal(queries.length, 8);
    }
  );
}

test("malformed insertion response fails closed", async () => {
  const { tx, queries } = fixture({
    responses: { 7: null }
  });

  await assert.rejects(
    prepareSkipperCampaignQueue(
      tx, requestId, generation
    ),
    /CAMPAIGN_QUEUE_INSERT_UNCONFIRMED/
  );

  assert.equal(queries.length, 8);
});

for (const value of [
  undefined, null, -1, 1.5, true, "03", 0, 2, 4
]) {
  test(
    "rejects invalid prepared count: " + String(value),
    async () => {
      const { tx, queries } = fixture({
        responses: {
          9: [[{ preparedCount: value }], []]
        }
      });

      await assert.rejects(
        prepareSkipperCampaignQueue(
          tx, requestId, generation
        ),
        /CAMPAIGN_QUEUE_COUNT_MISMATCH/
      );

      assert.equal(queries.length, 10);
    }
  );
}

for (const response of [
  null,
  [[], []],
  [[
    { preparedCount: 3 },
    { preparedCount: 3 }
  ], []]
]) {
  test("invalid queue readback is rejected", async () => {
    const { tx, queries } = fixture({
      responses: { 9: response }
    });

    await assert.rejects(
      prepareSkipperCampaignQueue(
        tx, requestId, generation
      ),
      /CAMPAIGN_QUEUE_READBACK_UNAVAILABLE/
    );

    assert.equal(queries.length, 10);
  });
}

for (let stage = 0; stage < 10; stage++) {
  test("storage failure at stage " + stage, async () => {
    const { tx, queries } = fixture({
      failAt: stage
    });

    await assert.rejects(
      prepareSkipperCampaignQueue(
        tx, requestId, generation
      ),
      /QUEUE_STORAGE_FAILURE/
    );

    assert.equal(queries.length, stage + 1);
  });

  test("cancellation at stage " + stage, async () => {
    const controller = new AbortController();

    const { tx, queries } = fixture({
      afterQuery(index) {
        if (index === stage) {
          controller.abort(
            new Error("QUEUE_CANCELLED")
          );
        }
      }
    });

    await assert.rejects(
      prepareSkipperCampaignQueue(
        tx,
        requestId,
        generation,
        controller.signal
      ),
      /QUEUE_CANCELLED/
    );

    assert.equal(queries.length, stage + 1);
  });
}

test("pre-cancelled request cannot access storage", async () => {
  const controller = new AbortController();

  controller.abort(new Error("QUEUE_CANCELLED"));

  const { tx, queries } = fixture();

  await assert.rejects(
    prepareSkipperCampaignQueue(
      tx, requestId, generation, controller.signal
    ),
    /QUEUE_CANCELLED/
  );

  assert.equal(queries.length, 0);
});

test("existing snapshot prevents queue preparation", async () => {
  const { tx, queries } = fixture({
    responses: {
      1: [[{ requestId }], []]
    }
  });

  await assert.rejects(
    prepareSkipperCampaignQueue(
      tx, requestId, generation
    ),
    /CAMPAIGN_RECIPIENT_SNAPSHOT_EXISTS/
  );

  assert.equal(queries.length, 2);
});

test("new queue rows carry original campaign identity", async () => {
  const { tx, queries } = fixture();

  await prepareSkipperCampaignQueue(
    tx, requestId, generation
  );

  assert.match(
    queries[7].sql,
    /campaignRequestId/
  );

  assert.match(
    queries[7].sql,
    /r\.requestId/
  );

  assert.match(
    queries[7].sql,
    /q\.memberId IS NULL/
  );
});

test("existing rows receive ownership without resetting state", async () => {
  const { tx, queries } = fixture({ inserted: 0 });

  await prepareSkipperCampaignQueue(
    tx, requestId, generation
  );

  const assignment = queries[8].sql;

  for (const predicate of [
    /UPDATE skipper_registration_outreach_queue q/,
    /SET q\.campaignRequestId = r\.requestId/,
    /r\.requestId =/,
    /m\.isApproved = 0/,
    /BINARY m\.email = BINARY r\.recipientEmail/,
    /q\.status = 'queued'/,
    /q\.claimId IS NULL/,
    /q\.reservationId IS NULL/,
    /q\.authorityGeneration IS NULL/,
    /q\.campaignRequestId IS NULL/
  ]) {
    assert.match(assignment, predicate);
  }

  assert.deepEqual(
    queries[8].params,
    [requestId]
  );

  assert.doesNotMatch(
    assignment,
    /SET\s+q\.(status|dueAt|claimId|reservationId|authorityGeneration)\s*=/i
  );
});

test("readback requires exact campaign ownership", async () => {
  const { tx, queries } = fixture();

  await prepareSkipperCampaignQueue(
    tx, requestId, generation
  );

  assert.match(
    queries[9].sql,
    /q\.campaignRequestId = r\.requestId/
  );
});

test("snapshot excludes previously assigned queue rows", async () => {
  const { tx, queries } = fixture();

  await prepareSkipperCampaignQueue(
    tx, requestId, generation
  );

  assert.match(
    queries[3].sql,
    /q\.campaignRequestId IS NOT NULL/
  );
});

for (const value of [
  undefined,
  null,
  -1,
  1.5,
  true,
  "2",
  0,
  1,
  3,
  4
]) {
  test(
    "rejects conflicting ownership assignment: " +
      String(value),
    async () => {
      const { tx, queries } = fixture({
        inserted: 1,
        responses: {
          8: [{ affectedRows: value }, []]
        }
      });

      await assert.rejects(
        prepareSkipperCampaignQueue(
          tx, requestId, generation
        ),
        /CAMPAIGN_QUEUE_ASSIGNMENT_MISMATCH/
      );

      assert.equal(queries.length, 9);
    }
  );
}

test("malformed assignment response fails closed", async () => {
  const { tx, queries } = fixture({
    responses: { 8: null }
  });

  await assert.rejects(
    prepareSkipperCampaignQueue(
      tx, requestId, generation
    ),
    /CAMPAIGN_QUEUE_ASSIGNMENT_MISMATCH/
  );

  assert.equal(queries.length, 9);
});

test("partial ownership assignment cannot complete campaign", async () => {
  const { tx, queries } = fixture({
    inserted: 1,
    responses: {
      8: [{ affectedRows: 1 }, []]
    }
  });

  await assert.rejects(
    prepareSkipperCampaignQueue(
      tx, requestId, generation
    ),
    /CAMPAIGN_QUEUE_ASSIGNMENT_MISMATCH/
  );

  assert.equal(queries.length, 9);
});

test("ownership lost before readback prevents completion", async () => {
  const { tx, queries } = fixture({
    responses: {
      9: [[{ preparedCount: 2 }], []]
    }
  });

  await assert.rejects(
    prepareSkipperCampaignQueue(
      tx, requestId, generation
    ),
    /CAMPAIGN_QUEUE_COUNT_MISMATCH/
  );

  assert.equal(queries.length, 10);
});
