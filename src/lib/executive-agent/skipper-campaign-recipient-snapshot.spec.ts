import test from "node:test";
import assert from "node:assert/strict";

import { MySqlDialect } from "drizzle-orm/mysql-core";

import {
  snapshotSkipperPendingRecipients
} from "./skipper-campaign-recipient-snapshot";

const dialect = new MySqlDialect();

const requestId =
  "11111111-1111-4111-8111-111111111111";

const generation =
  "22222222-2222-4222-8222-222222222222";

const context = {
  requestId,
  authorityGeneration: generation
};

function fixture(options: {
  count?: number;
  responses?: Record<number, unknown>;
  failAt?: number;
  afterQuery?: (index: number) => void;
} = {}) {
  const count = options.count ?? 3;

  const queries: {
    sql: string;
    params: unknown[];
  }[] = [];

  const responses: unknown[] = [
    [[context], []],
    [[], []],
    [[], []],
    [{ affectedRows: count }, []],
    [[{ recipientCount: count }], []],
    [{ affectedRows: 1 }, []],
    [[{
      requestId,
      initialAuthorityGeneration: generation,
      recipientCount: count
    }], []]
  ];

  const tx = {
    async execute(
      query: Parameters<typeof dialect.sqlToQuery>[0]
    ) {
      const compiled = dialect.sqlToQuery(query);
      const index = queries.length;

      queries.push(compiled);

      if (options.failAt === index) {
        throw new Error("SNAPSHOT_STORAGE_FAILURE");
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

test("captures and confirms eligible recipients", async () => {
  const { tx, queries } = fixture();

  const receipt = await snapshotSkipperPendingRecipients(
    tx, requestId, generation
  );

  assert.deepEqual(receipt, {
    requestId,
    authorityGeneration: generation,
    recipientCount: 3
  });

  assert.equal(Object.isFrozen(receipt), true);
  assert.equal(queries.length, 7);

  assert.match(
    queries[0].sql,
    /s\.audience = 'pending_accounts'/
  );

  assert.match(
    queries[0].sql,
    /a\.authorityKind = 'campaign'/
  );

  assert.match(
    queries[0].sql,
    /g\.status = 'pending'/
  );

  assert.match(
    queries[0].sql,
    /FOR UPDATE/
  );

  assert.match(
    queries[3].sql,
    /INSERT INTO skipper_campaign_recipients/
  );

  assert.match(
    queries[5].sql,
    /INSERT INTO skipper_campaign_recipient_snapshots/
  );

  assert.deepEqual(
    queries[5].params,
    [requestId, generation, 3]
  );

  assert.deepEqual(
    Object.keys(receipt).sort(),
    [
      "authorityGeneration",
      "recipientCount",
      "requestId"
    ]
  );
});

test("zero recipients still creates completion marker", async () => {
  const { tx, queries } = fixture({ count: 0 });

  const receipt = await snapshotSkipperPendingRecipients(
    tx, requestId, generation
  );

  assert.equal(receipt.recipientCount, 0);
  assert.equal(queries.length, 7);

  assert.deepEqual(
    queries[5].params,
    [requestId, generation, 0]
  );
});

test("recipient selection preserves eligibility boundaries", async () => {
  const { tx, queries } = fixture();

  await snapshotSkipperPendingRecipients(
    tx, requestId, generation
  );

  const selection = queries[3].sql;

  for (const predicate of [
    /m\.isApproved = 0/,
    /e\.revokedAt IS NULL/,
    /p\.suppressedAt IS NULL/,
    /p\.consentRecordedAt = e\.consentRecordedAt/,
    /v\.revokedAt IS NULL/,
    /v\.consumedAt IS NOT NULL/,
    /v\.consumedAt < v\.expiresAt/,
    /v\.consumedAt <= e\.enrolledAt/,
    /BINARY m\.email = BINARY e\.recipientEmail/,
    /BINARY p\.recipientEmail = BINARY e\.recipientEmail/,
    /BINARY v\.recipientEmail = BINARY e\.recipientEmail/,
    /REGEXP/,
    /n\.status = 'BOUNCED'/,
    /n\.status IN \('PENDING', 'SENT'\)/,
    /q\.claimId IS NOT NULL/,
    /q\.reservationId IS NOT NULL/,
    /q\.authorityGeneration IS NOT NULL/
  ]) {
    assert.match(selection, predicate);
  }

  for (const query of queries) {
    assert.doesNotMatch(
      query.sql,
      /\b(UPDATE|DELETE)\s+marketplace_users\b/i
    );

    assert.doesNotMatch(
      query.sql,
      /INSERT INTO email_notifications/i
    );
  }
});

for (const [name, request, authority] of [
  ["invalid request", "invalid", generation],
  ["invalid generation", requestId, "invalid"],
  ["identical identifiers", requestId, requestId]
]) {
  test(name + " cannot access storage", async () => {
    const { tx, queries } = fixture();

    await assert.rejects(
      snapshotSkipperPendingRecipients(
        tx, request, authority
      ),
      /INVALID_CAMPAIGN_RECIPIENT_CONTEXT/
    );

    assert.equal(queries.length, 0);
  });
}

for (const [name, response] of [
  ["missing", [[], []]],
  ["duplicate", [[context, context], []]],
  ["malformed", null],
  ["substituted request", [[{
    ...context,
    requestId: generation
  }], []]],
  ["substituted generation", [[{
    ...context,
    authorityGeneration: requestId
  }], []]]
]) {
  test(name + " campaign context is rejected", async () => {
    const { tx, queries } = fixture({
      responses: { 0: response }
    });

    await assert.rejects(
      snapshotSkipperPendingRecipients(
        tx, requestId, generation
      ),
      /CAMPAIGN_RECIPIENT_CONTEXT_UNAVAILABLE/
    );

    assert.equal(queries.length, 1);
  });
}

test("completed empty snapshot cannot be expanded", async () => {
  const { tx, queries } = fixture({
    count: 0,
    responses: {
      1: [[{ requestId }], []]
    }
  });

  await assert.rejects(
    snapshotSkipperPendingRecipients(
      tx, requestId, generation
    ),
    /CAMPAIGN_RECIPIENT_SNAPSHOT_EXISTS/
  );

  assert.equal(queries.length, 2);
});

test("existing recipient rows cannot be replaced", async () => {
  const { tx, queries } = fixture({
    responses: {
      2: [[{ memberId: 7 }], []]
    }
  });

  await assert.rejects(
    snapshotSkipperPendingRecipients(
      tx, requestId, generation
    ),
    /CAMPAIGN_RECIPIENT_SNAPSHOT_EXISTS/
  );

  assert.equal(queries.length, 3);
});

for (const value of [
  undefined, null, -1, 1.5, true, "03"
]) {
  test(
    "invalid insertion count: " + String(value),
    async () => {
      const { tx, queries } = fixture({
        responses: {
          3: [{ affectedRows: value }, []]
        }
      });

      await assert.rejects(
        snapshotSkipperPendingRecipients(
          tx, requestId, generation
        ),
        /CAMPAIGN_RECIPIENT_INSERT_UNCONFIRMED/
      );

      assert.equal(queries.length, 4);
    }
  );
}

test("recipient count mismatch prevents completion", async () => {
  const { tx, queries } = fixture({
    responses: {
      4: [[{ recipientCount: 2 }], []]
    }
  });

  await assert.rejects(
    snapshotSkipperPendingRecipients(
      tx, requestId, generation
    ),
    /CAMPAIGN_RECIPIENT_COUNT_MISMATCH/
  );

  assert.equal(queries.length, 5);
});

test("missing recipient readback prevents completion", async () => {
  const { tx, queries } = fixture({
    responses: { 4: [[], []] }
  });

  await assert.rejects(
    snapshotSkipperPendingRecipients(
      tx, requestId, generation
    ),
    /CAMPAIGN_RECIPIENT_READBACK_UNAVAILABLE/
  );

  assert.equal(queries.length, 5);
});

for (const count of [0, 2, undefined]) {
  test(
    "unconfirmed completion insertion: " + String(count),
    async () => {
      const { tx, queries } = fixture({
        responses: {
          5: [{ affectedRows: count }, []]
        }
      });

      await assert.rejects(
        snapshotSkipperPendingRecipients(
          tx, requestId, generation
        ),
        /CAMPAIGN_SNAPSHOT_COMPLETION_UNCONFIRMED/
      );

      assert.equal(queries.length, 6);
    }
  );
}

const marker = {
  requestId,
  initialAuthorityGeneration: generation,
  recipientCount: 3
};

for (const [name, response] of [
  ["missing", [[], []]],
  ["duplicate", [[marker, marker], []]],
  ["malformed", null],
  ["wrong request", [[{
    ...marker,
    requestId: generation
  }], []]],
  ["wrong generation", [[{
    ...marker,
    initialAuthorityGeneration: requestId
  }], []]],
  ["wrong count", [[{
    ...marker,
    recipientCount: 4
  }], []]]
]) {
  test(name + " completion marker fails closed", async () => {
    const { tx, queries } = fixture({
      responses: { 6: response }
    });

    await assert.rejects(
      snapshotSkipperPendingRecipients(
        tx, requestId, generation
      ),
      /CAMPAIGN_SNAPSHOT_COMPLETION_MISMATCH/
    );

    assert.equal(queries.length, 7);
  });
}

for (let stage = 0; stage < 7; stage++) {
  test("storage failure at stage " + stage, async () => {
    const { tx, queries } = fixture({
      failAt: stage
    });

    await assert.rejects(
      snapshotSkipperPendingRecipients(
        tx, requestId, generation
      ),
      /SNAPSHOT_STORAGE_FAILURE/
    );

    assert.equal(queries.length, stage + 1);
  });

  test("cancellation at stage " + stage, async () => {
    const controller = new AbortController();

    const { tx, queries } = fixture({
      afterQuery(index) {
        if (index === stage) {
          controller.abort(
            new Error("SNAPSHOT_CANCELLED")
          );
        }
      }
    });

    await assert.rejects(
      snapshotSkipperPendingRecipients(
        tx,
        requestId,
        generation,
        controller.signal
      ),
      /SNAPSHOT_CANCELLED/
    );

    assert.equal(queries.length, stage + 1);
  });
}

test("pre-cancelled request cannot access storage", async () => {
  const controller = new AbortController();

  controller.abort(new Error("SNAPSHOT_CANCELLED"));

  const { tx, queries } = fixture();

  await assert.rejects(
    snapshotSkipperPendingRecipients(
      tx,
      requestId,
      generation,
      controller.signal
    ),
    /SNAPSHOT_CANCELLED/
  );

  assert.equal(queries.length, 0);
});
