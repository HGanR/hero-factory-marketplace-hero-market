import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  createExecutionAuthorityBoundary,
  type ExecutionApproval,
} from "./executive-execution-authority";

import {
  executeWithAuthority,
} from "./executive-guarded-execution";

async function fixture() {
  const boundary = createExecutionAuthorityBoundary();
  const database = {};

  const row: ExecutionApproval = {
    id: "guarded-approval",
    adminUserId: 11,
    proposedAction: "createSpecializedAgent",
    targetType: "agent",
    targetId: null,
    payloadJson: '{"templateKey":"support"}',
    status: "pending",
    executedAt: null,
  };

  let claimed = false;
  let runs = 0;

  const authority = await boundary.claim({
    database,
    adminUserId: 11,
    approvalId: row.id,
    readApproval: async () => ({ ...row }),
    claimPending: async () => {
      if (claimed) return false;
      claimed = true;
      return true;
    },
  });

  assert.ok(authority);

  const input = {
    database,
    adminUserId: 11,
    authority,
  };

  const ports = {
    consume: (
      database: object,
      adminUserId: number,
      authority: typeof input.authority
    ) => boundary.consume({
      database,
      adminUserId,
      authority,
    }),

    execute: async (
      approval: Readonly<ExecutionApproval>
    ) => {
      runs++;
      return {
        ok: true,
        payloadJson: approval.payloadJson,
      };
    },
  };

  return {
    input,
    ports,
    row,
    runs: () => runs,
  };
}

describe("Executive guarded execution", () => {
  it("dispatches a valid single-use authority", async () => {
    const f = await fixture();

    const result = await executeWithAuthority(
      f.input,
      f.ports
    );

    assert.equal(result.authorized, true);
    assert.equal(f.runs(), 1);
  });

  it("rejects fabricated authority before dispatch", async () => {
    const f = await fixture();

    const result = await executeWithAuthority({
      ...f.input,
      authority: {
        approvalId: f.row.id,
      },
    }, f.ports);

    assert.equal(result.authorized, false);
    assert.equal(f.runs(), 0);
  });

  it("rejects invalid administrator identity", async () => {
    const f = await fixture();

    const result = await executeWithAuthority({
      ...f.input,
      adminUserId: 0,
    }, f.ports);

    assert.equal(result.authorized, false);
    assert.equal(f.runs(), 0);
  });

  it("rejects cross-account dispatch", async () => {
    const f = await fixture();

    const result = await executeWithAuthority({
      ...f.input,
      adminUserId: 22,
    }, f.ports);

    assert.equal(result.authorized, false);
    assert.equal(f.runs(), 0);
  });

  it("rejects cross-database dispatch", async () => {
    const f = await fixture();

    const result = await executeWithAuthority({
      ...f.input,
      database: {},
    }, f.ports);

    assert.equal(result.authorized, false);
    assert.equal(f.runs(), 0);
  });

  it("rejects repeated execution", async () => {
    const f = await fixture();

    await executeWithAuthority(f.input, f.ports);

    const repeated = await executeWithAuthority(
      f.input,
      f.ports
    );

    assert.equal(repeated.authorized, false);
    assert.equal(f.runs(), 1);
  });

  it("dispatches only once under concurrency", async () => {
    const f = await fixture();

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        executeWithAuthority(f.input, f.ports)
      )
    );

    assert.equal(
      results.filter(r => r.authorized).length,
      1
    );

    assert.equal(f.runs(), 1);
  });

  it("dispatches the originally claimed payload", async () => {
    const f = await fixture();

    f.row.payloadJson = '{"templateKey":"changed"}';

    const result = await executeWithAuthority(
      f.input,
      f.ports
    );

    assert.equal(result.authorized, true);

    if (result.authorized) {
      assert.equal(
        result.result.payloadJson,
        '{"templateKey":"support"}'
      );
    }
  });

  it("does not replay after an uncertain executor failure", async () => {
    const f = await fixture();

    await assert.rejects(() =>
      executeWithAuthority(f.input, {
        ...f.ports,
        execute: async () => {
          throw new Error("Simulated response loss");
        },
      })
    );

    const repeated = await executeWithAuthority(
      f.input,
      f.ports
    );

    assert.equal(repeated.authorized, false);
    assert.equal(f.runs(), 0);
  });

  it("rejects an invalid consumed approval state", async () => {
    const f = await fixture();

    const result = await executeWithAuthority(
      f.input,
      {
        ...f.ports,
        consume: () => ({
          ...f.row,
          status: "executed",
        }),
      }
    );

    assert.equal(result.authorized, false);
    assert.equal(f.runs(), 0);
  });

  it("rejects mismatched consumed approval identity", async () => {
    const f = await fixture();

    const result = await executeWithAuthority(
      f.input,
      {
        ...f.ports,
        consume: () => ({
          ...f.row,
          id: "different-approval",
          status: "approved",
        }),
      }
    );

    assert.equal(result.authorized, false);
    assert.equal(f.runs(), 0);
  });

  it("rejects previously executed approval records", async () => {
    const f = await fixture();

    const result = await executeWithAuthority(
      f.input,
      {
        ...f.ports,
        consume: () => ({
          ...f.row,
          status: "approved",
          executedAt: new Date(),
        }),
      }
    );

    assert.equal(result.authorized, false);
    assert.equal(f.runs(), 0);
  });
});
