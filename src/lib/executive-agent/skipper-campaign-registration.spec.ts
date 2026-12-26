import test from "node:test";
import assert from "node:assert/strict";

import {
  MySqlDialect
} from "drizzle-orm/mysql-core";

import {
  insertGovernanceRequest
} from "./skipper-governance-request-registration";

import {
  createGovernanceFingerprint,
  type GovernanceFingerprintInput
} from "./skipper-governance-fingerprint";

const dialect = new MySqlDialect();

const input: GovernanceFingerprintInput = {
  requestId: "11111111-1111-4111-8111-111111111111",
  adminUserId: 1,
  workflow: "registration_outreach",
  action: "grant",
  rationale: "Executive authorized pending account outreach.",
  humanConfirmed: true,
  expectedAuthorityGeneration: null,
  durationHours: 72,
  campaignScope: {
    audience: "pending_accounts",
    durationHours: 72,
    replies: true,
    notify: true
  }
};

function harness(options: {
  campaignRows?: number;
  failCampaign?: boolean;
  afterJournal?: () => void;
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

      if (compiled.sql.includes("SELECT id")) {
        return [[{ id: 1 }], []];
      }

      if (compiled.sql.includes(
        "INSERT INTO skipper_governance_requests"
      )) {
        options.afterJournal?.();
        return [{ affectedRows: 1 }, []];
      }

      if (compiled.sql.includes(
        "INSERT INTO skipper_campaign_scopes"
      )) {
        if (options.failCampaign) {
          throw new Error("CAMPAIGN_STORAGE_FAILURE");
        }

        return [{
          affectedRows: options.campaignRows ?? 1
        }, []];
      }

      throw new Error("UNEXPECTED_QUERY");
    }
  };

  return { tx, queries };
}

process.env.ADMIN_USERNAME = "campaign-test-admin";

test("campaign registration persists both records", async () => {
  const { tx, queries } = harness();

  const result = await insertGovernanceRequest(tx, input);

  assert.equal(queries.length, 3);
  assert.match(queries[1].sql, /skipper_governance_requests/);
  assert.match(queries[2].sql, /skipper_campaign_scopes/);
  assert.equal(result.status, "pending");
  assert.equal(
    result.requestFingerprint,
    createGovernanceFingerprint(input)
  );
  assert.equal(Object.isFrozen(result), true);
});

test("campaign insertion binds exact executive permissions", async () => {
  const { tx, queries } = harness();

  await insertGovernanceRequest(tx, input);

  assert.deepEqual(queries[2].params, [
    input.requestId,
    createGovernanceFingerprint(input),
    1,
    "pending_accounts",
    72,
    1,
    1
  ]);
});

test("legacy registration does not require campaign storage", async () => {
  const { tx, queries } = harness();

  await insertGovernanceRequest(tx, {
    ...input,
    campaignScope: undefined
  });

  assert.equal(queries.length, 2);
});

test("campaign storage failure returns no registration receipt", async () => {
  const { tx } = harness({
    failCampaign: true
  });

  await assert.rejects(
    insertGovernanceRequest(tx, input),
    /CAMPAIGN_STORAGE_FAILURE/
  );
});

test("unconfirmed campaign insertion fails closed", async () => {
  for (const campaignRows of [0, 2]) {
    const { tx } = harness({ campaignRows });

    await assert.rejects(
      insertGovernanceRequest(tx, input),
      /UNCONFIRMED_REQUEST_REGISTRATION/
    );
  }
});

test("invalid campaign scope cannot access storage", async () => {
  const { tx, queries } = harness();

  await assert.rejects(
    insertGovernanceRequest(tx, {
      ...input,
      campaignScope: {
        ...input.campaignScope!,
        durationHours: 73
      }
    }),
    /INVALID_CAMPAIGN_SCOPE/
  );

  assert.equal(queries.length, 0);
});

test("caller mutation cannot change captured campaign scope", async () => {
  const mutable = {
    ...input,
    campaignScope: {
      ...input.campaignScope!
    }
  };

  const expected = createGovernanceFingerprint(mutable);

  const { tx, queries } = harness({
    afterJournal() {
      mutable.campaignScope.replies = false;
      mutable.campaignScope.notify = false;
    }
  });

  const result = await insertGovernanceRequest(tx, mutable);

  assert.equal(result.requestFingerprint, expected);
  assert.deepEqual(
    queries[2].params.slice(-2),
    [1, 1]
  );
});

test("cancellation prevents campaign insertion", async () => {
  const controller = new AbortController();

  const { tx, queries } = harness({
    afterJournal() {
      controller.abort();
    }
  });

  await assert.rejects(
    insertGovernanceRequest(
      tx,
      input,
      controller.signal
    )
  );

  assert.equal(queries.length, 2);
});
