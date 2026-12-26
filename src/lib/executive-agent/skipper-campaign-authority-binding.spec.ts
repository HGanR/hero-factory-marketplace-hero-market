import test from "node:test";
import assert from "node:assert/strict";

import { MySqlDialect } from "drizzle-orm/mysql-core";

import {
  bindSkipperCampaignGeneration
} from "./skipper-campaign-authority-binding";

const dialect = new MySqlDialect();

const requestId =
  "11111111-1111-4111-8111-111111111111";

const generation =
  "22222222-2222-4222-8222-222222222222";

const row = {
  requestId,
  authorityGeneration: generation
};

function fixture(options: {
  affectedRows?: number;
  readback?: unknown;
  failInsertion?: boolean;
  failReadback?: boolean;
  afterInsertion?: () => void;
  afterReadback?: () => void;
} = {}) {
  const queries: {
    sql: string;
    params: unknown[];
  }[] = [];

  const tx = {
    async execute(query: Parameters<
      typeof dialect.sqlToQuery
    >[0]) {
      const compiled = dialect.sqlToQuery(query);

      queries.push(compiled);

      if (compiled.sql.includes(
        "INSERT INTO skipper_campaign_authority_bindings"
      )) {
        if (options.failInsertion) {
          throw new Error("BINDING_STORAGE_FAILURE");
        }

        options.afterInsertion?.();

        return [{
          affectedRows: options.affectedRows ?? 1
        }, []];
      }

      if (compiled.sql.includes(
        "FROM skipper_campaign_authority_bindings"
      )) {
        if (options.failReadback) {
          throw new Error("BINDING_READBACK_FAILURE");
        }

        options.afterReadback?.();

        return Object.hasOwn(options, "readback")
          ? options.readback
          : [[row], []];
      }

      throw new Error("UNEXPECTED_QUERY");
    }
  };

  return { tx, queries };
}

test("binds exact campaign request and generation", async () => {
  const { tx, queries } = fixture();

  await bindSkipperCampaignGeneration(
    tx, requestId, generation
  );

  assert.equal(queries.length, 2);

  assert.deepEqual(
    queries[0].params,
    [generation, requestId]
  );

  assert.deepEqual(
    queries[1].params,
    [generation]
  );

  assert.match(queries[0].sql, /fingerprintVersion = 2/);
  assert.match(queries[1].sql, /FOR UPDATE/);
});

test("invalid identifiers cannot access storage", async () => {
  for (const [request, authority] of [
    ["invalid", generation],
    [requestId, "invalid"],
    [requestId, requestId]
  ]) {
    const { tx, queries } = fixture();

    await assert.rejects(
      bindSkipperCampaignGeneration(
        tx, request, authority
      ),
      /INVALID_CAMPAIGN_BINDING/
    );

    assert.equal(queries.length, 0);
  }
});

test("missing campaign scope cannot create binding", async () => {
  const { tx, queries } = fixture({
    affectedRows: 0
  });

  await assert.rejects(
    bindSkipperCampaignGeneration(
      tx, requestId, generation
    ),
    /UNCONFIRMED_CAMPAIGN_BINDING/
  );

  assert.equal(queries.length, 1);
});

test("multiple inserted bindings fail closed", async () => {
  const { tx } = fixture({
    affectedRows: 2
  });

  await assert.rejects(
    bindSkipperCampaignGeneration(
      tx, requestId, generation
    ),
    /UNCONFIRMED_CAMPAIGN_BINDING/
  );
});

test("substituted campaign request fails closed", async () => {
  const { tx } = fixture({
    readback: [[{
      ...row,
      requestId: generation
    }], []]
  });

  await assert.rejects(
    bindSkipperCampaignGeneration(
      tx, requestId, generation
    ),
    /CAMPAIGN_BINDING_MISMATCH/
  );
});

test("substituted generation fails closed", async () => {
  const { tx } = fixture({
    readback: [[{
      ...row,
      authorityGeneration: requestId
    }], []]
  });

  await assert.rejects(
    bindSkipperCampaignGeneration(
      tx, requestId, generation
    ),
    /CAMPAIGN_BINDING_MISMATCH/
  );
});

test("missing or ambiguous readback fails closed", async () => {
  for (const readback of [
    null,
    undefined,
    [],
    [[], []],
    [[row, row], []]
  ]) {
    const { tx } = fixture({ readback });

    await assert.rejects(
      bindSkipperCampaignGeneration(
        tx, requestId, generation
      ),
      /UNCONFIRMED_CAMPAIGN_BINDING/
    );
  }
});

test("storage insertion failure propagates", async () => {
  const { tx } = fixture({
    failInsertion: true
  });

  await assert.rejects(
    bindSkipperCampaignGeneration(
      tx, requestId, generation
    ),
    /BINDING_STORAGE_FAILURE/
  );
});

test("storage readback failure propagates", async () => {
  const { tx } = fixture({
    failReadback: true
  });

  await assert.rejects(
    bindSkipperCampaignGeneration(
      tx, requestId, generation
    ),
    /BINDING_READBACK_FAILURE/
  );
});

test("pre-cancelled binding never accesses storage", async () => {
  const controller = new AbortController();

  controller.abort();

  const { tx, queries } = fixture();

  await assert.rejects(
    bindSkipperCampaignGeneration(
      tx, requestId, generation,
      controller.signal
    )
  );

  assert.equal(queries.length, 0);
});

test("cancellation after insertion prevents readback", async () => {
  const controller = new AbortController();

  const { tx, queries } = fixture({
    afterInsertion() {
      controller.abort();
    }
  });

  await assert.rejects(
    bindSkipperCampaignGeneration(
      tx, requestId, generation,
      controller.signal
    )
  );

  assert.equal(queries.length, 1);
});

test("cancellation after readback denies success", async () => {
  const controller = new AbortController();

  const { tx } = fixture({
    afterReadback() {
      controller.abort();
    }
  });

  await assert.rejects(
    bindSkipperCampaignGeneration(
      tx, requestId, generation,
      controller.signal
    )
  );
});

import {
  carrySkipperCampaignGeneration
} from "./skipper-campaign-authority-binding";

const nextGeneration =
  "33333333-3333-4333-8333-333333333333";

function continuityFixture(options: {
  previous?: unknown;
  affectedRows?: number;
  afterPrevious?: () => void;
} = {}) {
  const queries: {
    sql: string;
    params: unknown[];
  }[] = [];

  const tx = {
    async execute(query: Parameters<
      typeof dialect.sqlToQuery
    >[0]) {
      const compiled = dialect.sqlToQuery(query);

      queries.push(compiled);

      if (compiled.sql.includes(
        "INNER JOIN skipper_campaign_scopes"
      )) {
        options.afterPrevious?.();

        return Object.hasOwn(options, "previous")
          ? options.previous
          : [[row], []];
      }

      if (compiled.sql.includes(
        "INSERT INTO skipper_campaign_authority_bindings"
      )) {
        return [{
          affectedRows: options.affectedRows ?? 1
        }, []];
      }

      if (compiled.sql.includes(
        "FROM skipper_campaign_authority_bindings"
      )) {
        return [[{
          requestId,
          authorityGeneration: nextGeneration
        }], []];
      }

      throw new Error("UNEXPECTED_QUERY");
    }
  };

  return { tx, queries };
}

test("generation rotation preserves original campaign", async () => {
  const { tx, queries } = continuityFixture();

  const result = await carrySkipperCampaignGeneration(
    tx, generation, nextGeneration
  );

  assert.equal(result, requestId);
  assert.equal(queries.length, 3);

  assert.deepEqual(
    queries[0].params,
    [generation]
  );

  assert.deepEqual(
    queries[1].params,
    [nextGeneration, requestId]
  );

  assert.match(queries[0].sql, /FOR UPDATE/);

  for (const query of queries) {
    assert.doesNotMatch(
      query.sql,
      /\b(UPDATE|DELETE)\s+skipper_campaign_scopes/i
    );
  }
});

test("missing previous binding never falls back to legacy authority", async () => {
  for (const previous of [
    null,
    undefined,
    [],
    [[], []],
    [[row, row], []]
  ]) {
    const { tx, queries } = continuityFixture({
      previous
    });

    await assert.rejects(
      carrySkipperCampaignGeneration(
        tx, generation, nextGeneration
      ),
      /CAMPAIGN_CONTINUITY_UNAVAILABLE/
    );

    assert.equal(queries.length, 1);
  }
});

test("substituted previous generation is rejected", async () => {
  const { tx, queries } = continuityFixture({
    previous: [[{
      ...row,
      authorityGeneration: nextGeneration
    }], []]
  });

  await assert.rejects(
    carrySkipperCampaignGeneration(
      tx, generation, nextGeneration
    ),
    /CAMPAIGN_CONTINUITY_MISMATCH/
  );

  assert.equal(queries.length, 1);
});

test("invalid persisted campaign identity is rejected", async () => {
  const { tx } = continuityFixture({
    previous: [[{
      ...row,
      requestId: "invalid"
    }], []]
  });

  await assert.rejects(
    carrySkipperCampaignGeneration(
      tx, generation, nextGeneration
    ),
    /CAMPAIGN_CONTINUITY_MISMATCH/
  );
});

test("invalid generation transition never accesses storage", async () => {
  for (const [previous, next] of [
    ["invalid", nextGeneration],
    [generation, "invalid"],
    [generation, generation]
  ]) {
    const { tx, queries } = continuityFixture();

    await assert.rejects(
      carrySkipperCampaignGeneration(
        tx, previous, next
      ),
      /INVALID_CAMPAIGN_TRANSITION/
    );

    assert.equal(queries.length, 0);
  }
});

test("failed replacement binding denies continuity", async () => {
  const { tx } = continuityFixture({
    affectedRows: 0
  });

  await assert.rejects(
    carrySkipperCampaignGeneration(
      tx, generation, nextGeneration
    ),
    /UNCONFIRMED_CAMPAIGN_BINDING/
  );
});

test("cancellation prevents replacement binding", async () => {
  const controller = new AbortController();

  const { tx, queries } = continuityFixture({
    afterPrevious() {
      controller.abort();
    }
  });

  await assert.rejects(
    carrySkipperCampaignGeneration(
      tx,
      generation,
      nextGeneration,
      controller.signal
    )
  );

  assert.equal(queries.length, 1);
});
