import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { reserveSkipperSend } from "./skipper-send-reservation";

type Db = Parameters<typeof reserveSkipperSend>[0];

function mockDb(fail = false) {
  const records = new Map<string, Record<string, unknown>>();

  const db = {
    insert() {
      return {
        async values(row: Record<string, unknown>) {
          if (fail) throw new Error("Database unavailable");

          const id = String(row.id);

          if (records.has(id)) {
            throw new Error("Duplicate primary key");
          }

          records.set(id, row);
        }
      };
    }
  } as unknown as Db;

  return { db, records };
}

const input = {
  approvalId: "approval-test-1",
  memberId: 1001,
  recipientEmail: "member@example.invalid",
  subject: "Membership introduction",
  bodyText: "Test correspondence.",
  purpose: "initial_outreach",
};

describe("SKIPPER transmission reservation", () => {
  it("creates a pending reservation", async () => {
    const { db, records } = mockDb();
    const id = await reserveSkipperSend(db, input);
    assert.equal(records.get(id)?.status, "PENDING");
    assert.equal(records.get(id)?.emailType, "SKIPPER_OUTREACH");
  });

  it("rejects duplicate initial outreach", async () => {
    const { db } = mockDb();
    await reserveSkipperSend(db, input);
    await assert.rejects(
      reserveSkipperSend(db, input),
      /Duplicate primary key/
    );
  });

  it("rejects initial outreach under another approval", async () => {
    const { db } = mockDb();
    await reserveSkipperSend(db, input);
    await assert.rejects(
      reserveSkipperSend(db, {
        ...input,
        approvalId: "approval-test-2",
        subject: "Different introduction",
      }),
      /Duplicate primary key/
    );
  });

  it("permits separate members", async () => {
    const { db } = mockDb();
    const first = await reserveSkipperSend(db, input);
    const second = await reserveSkipperSend(db, {
      ...input,
      memberId: 1002,
      recipientEmail: "other@example.invalid",
    });
    assert.notEqual(first, second);
  });

  it("rejects identical follow-ups", async () => {
    const { db } = mockDb();
    const followup = {
      ...input,
      purpose: "follow_up",
    };
    await reserveSkipperSend(db, followup);
    await assert.rejects(
      reserveSkipperSend(db, followup),
      /Duplicate primary key/
    );
  });

  it("permits distinct follow-up content", async () => {
    const { db } = mockDb();
    const followup = {
      ...input,
      purpose: "follow_up",
    };
    const first = await reserveSkipperSend(db, followup);
    const second = await reserveSkipperSend(db, {
      ...followup,
      bodyText: "Different follow-up.",
    });
    assert.notEqual(first, second);
  });

  it("fails closed when storage is unavailable", async () => {
    const { db } = mockDb(true);
    await assert.rejects(
      reserveSkipperSend(db, input),
      /Database unavailable/
    );
  });

  it("preserves approval and reconciliation metadata", async () => {
    const { db, records } = mockDb();
    const id = await reserveSkipperSend(db, input);
    const metadata = JSON.parse(
      String(records.get(id)?.metadata)
    );
    assert.equal(metadata.approvalId, input.approvalId);
    assert.equal(metadata.reconciliationRequired, true);
  });

  it("allows only one identical concurrent reservation", async () => {
    const { db, records } = mockDb();

    const results = await Promise.allSettled([
      reserveSkipperSend(db, input),
      reserveSkipperSend(db, input),
    ]);

    assert.equal(
      results.filter(r => r.status === "fulfilled").length,
      1
    );
    assert.equal(
      results.filter(r => r.status === "rejected").length,
      1
    );
    assert.equal(records.size, 1);
  });
});
