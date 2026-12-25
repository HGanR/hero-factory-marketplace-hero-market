import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createExecutionAuthorityBoundary,
  type ExecutionApproval,
} from "./executive-execution-authority";

function fixture() {
  const boundary = createExecutionAuthorityBoundary();
  const database = {};
  const row: ExecutionApproval = {
    id: "approval-1",
    adminUserId: 11,
    proposedAction: "createSpecializedAgent",
    targetType: "agent",
    targetId: null,
    payloadJson: '{"templateKey":"support"}',
    status: "pending",
    executedAt: null,
  };

  let claimed = false;
  let reads = 0;

  const input = {
    database,
    adminUserId: 11,
    approvalId: row.id,
    readApproval: async () => {
      reads++;
      return { ...row };
    },
    claimPending: async () => {
      if (claimed) return false;
      claimed = true;
      return true;
    },
  };

  return {
    boundary,
    database,
    row,
    input,
    reads: () => reads,
  };
}

describe("Executive single-use execution authority", () => {
  it("issues authority after a successful claim", async () => {
    const f = fixture();
    assert.ok(await f.boundary.claim(f.input));
  });

  it("rejects invalid administrator identities", async () => {
    const f = fixture();
    assert.equal(await f.boundary.claim({
      ...f.input,
      adminUserId: 0,
    }), null);
    assert.equal(f.reads(), 0);
  });

  it("rejects synthetic legacy approvals", async () => {
    const f = fixture();
    assert.equal(await f.boundary.claim({
      ...f.input,
      approvalId: "legacy-inline",
    }), null);
    assert.equal(f.reads(), 0);
  });

  it("rejects missing persisted approvals", async () => {
    const f = fixture();
    assert.equal(await f.boundary.claim({
      ...f.input,
      readApproval: async () => null,
    }), null);
  });

  it("rejects foreign approval owners", async () => {
    const f = fixture();
    f.row.adminUserId = 22;
    assert.equal(await f.boundary.claim(f.input), null);
  });

  it("rejects mismatched approval identities", async () => {
    const f = fixture();
    f.row.id = "different-approval";
    assert.equal(await f.boundary.claim(f.input), null);
  });

  for (const status of [
    "approved", "rejected", "executed", "failed",
  ]) {
    it(`rejects ${status} approvals`, async () => {
      const f = fixture();
      f.row.status = status;
      assert.equal(await f.boundary.claim(f.input), null);
    });
  }

  it("rejects previously executed records", async () => {
    const f = fixture();
    f.row.executedAt = new Date();
    assert.equal(await f.boundary.claim(f.input), null);
  });

  it("rejects unsuccessful persisted claims", async () => {
    const f = fixture();
    assert.equal(await f.boundary.claim({
      ...f.input,
      claimPending: async () => false,
    }), null);
  });

  it("permits only one concurrent successful claim", async () => {
    const f = fixture();
    const results = await Promise.all([
      f.boundary.claim(f.input),
      f.boundary.claim(f.input),
    ]);
    assert.equal(results.filter(Boolean).length, 1);
  });

  it("rejects fabricated authority objects", () => {
    const f = fixture();
    assert.equal(f.boundary.consume({
      database: f.database,
      adminUserId: 11,
      authority: { approvalId: f.row.id },
    }), null);
  });

  it("rejects authority from another boundary", async () => {
    const f = fixture();
    const authority = await f.boundary.claim(f.input);
    assert.ok(authority);

    const other = createExecutionAuthorityBoundary();

    assert.equal(other.consume({
      database: f.database,
      adminUserId: 11,
      authority,
    }), null);
  });

  it("rejects cross-account execution", async () => {
    const f = fixture();
    const authority = await f.boundary.claim(f.input);
    assert.ok(authority);

    assert.equal(f.boundary.consume({
      database: f.database,
      adminUserId: 22,
      authority,
    }), null);
  });

  it("rejects execution against another database", async () => {
    const f = fixture();
    const authority = await f.boundary.claim(f.input);
    assert.ok(authority);

    assert.equal(f.boundary.consume({
      database: {},
      adminUserId: 11,
      authority,
    }), null);
  });

  it("consumes valid authority exactly once", async () => {
    const f = fixture();
    const authority = await f.boundary.claim(f.input);
    assert.ok(authority);

    const input = {
      database: f.database,
      adminUserId: 11,
      authority,
    };

    assert.equal(
      f.boundary.consume(input)?.status,
      "approved"
    );

    assert.equal(f.boundary.consume(input), null);
  });

  it("preserves the originally claimed payload", async () => {
    const f = fixture();
    const authority = await f.boundary.claim(f.input);
    assert.ok(authority);

    f.row.payloadJson = '{"templateKey":"social_media"}';

    const approval = f.boundary.consume({
      database: f.database,
      adminUserId: 11,
      authority,
    });

    assert.equal(
      approval?.payloadJson,
      '{"templateKey":"support"}'
    );
  });

  it("does not issue authority when claiming throws", async () => {
    const f = fixture();

    await assert.rejects(() => f.boundary.claim({
      ...f.input,
      claimPending: async () => {
        throw new Error("Claim unavailable");
      },
    }));
  });
});
