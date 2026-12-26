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

const campaignClaimId =
  "33333333-3333-4333-8333-333333333333";

const campaignAuthority = Object.freeze({
  campaignRequestId:
    "22222222-2222-4222-8222-222222222222",
  authorityGeneration:
    "11111111-1111-4111-8111-111111111111",
  registrationClaimId: campaignClaimId,
  adminUserId: 7,
  approvalId: "standing-" + campaignClaimId,
  memberId: input.memberId,
  recipientEmail: input.recipientEmail,
});

const campaignInput = {
  ...input,
  approvalId: campaignAuthority.approvalId,
  automaticRegistration: {
    claimId: campaignClaimId,
    authorizedBy: 7,
  },
  campaignAuthority,
};

describe("SKIPPER campaign transmission reservations", () => {
  it("preserves exact campaign ownership metadata", async () => {
    const { db, records } = mockDb();
    const id = await reserveSkipperSend(db, campaignInput);
    const row = records.get(id);
    const metadata = JSON.parse(String(row?.metadata));

    assert.equal(row?.status, "PENDING");
    assert.equal(row?.userId, campaignAuthority.memberId);
    assert.equal(
      row?.recipientEmail,
      campaignAuthority.recipientEmail
    );

    assert.deepEqual(metadata, {
      approvalId: campaignAuthority.approvalId,
      purpose: "initial_outreach",
      authorizationMode: "campaign_registration",
      registrationClaimId: campaignClaimId,
      authorizedBy: 7,
      campaignRequestId:
        campaignAuthority.campaignRequestId,
      authorityGeneration:
        campaignAuthority.authorityGeneration,
      campaignMetadataVersion: 1,
      reconciliationRequired: true,
    });
  });

  it("preserves the legacy reservation format", async () => {
    const { db, records } = mockDb();

    const id = await reserveSkipperSend(db, {
      ...campaignInput,
      campaignAuthority: undefined,
    });

    const metadata = JSON.parse(
      String(records.get(id)?.metadata)
    );

    assert.equal(
      metadata.authorizationMode,
      "standing_registration"
    );
    assert.equal(metadata.campaignRequestId, undefined);
    assert.equal(metadata.authorityGeneration, undefined);
    assert.equal(metadata.campaignMetadataVersion, undefined);
  });

  it("cannot bypass an existing legacy reservation", async () => {
    const { db, records } = mockDb();

    await reserveSkipperSend(db, input);

    await assert.rejects(
      reserveSkipperSend(db, campaignInput),
      /Duplicate primary key/
    );

    assert.equal(records.size, 1);
  });

  it("legacy cannot bypass a campaign reservation", async () => {
    const { db, records } = mockDb();

    await reserveSkipperSend(db, campaignInput);

    await assert.rejects(
      reserveSkipperSend(db, input),
      /Duplicate primary key/
    );

    assert.equal(records.size, 1);
  });

  it("a new campaign cannot resend initial outreach", async () => {
    const { db, records } = mockDb();

    await reserveSkipperSend(db, campaignInput);

    await assert.rejects(
      reserveSkipperSend(db, {
        ...campaignInput,
        campaignAuthority: {
          ...campaignAuthority,
          campaignRequestId:
            "44444444-4444-4444-8444-444444444444",
        },
      }),
      /Duplicate primary key/
    );

    assert.equal(records.size, 1);
  });

  it("generation rotation cannot bypass reservation", async () => {
    const { db, records } = mockDb();

    await reserveSkipperSend(db, campaignInput);

    await assert.rejects(
      reserveSkipperSend(db, {
        ...campaignInput,
        campaignAuthority: {
          ...campaignAuthority,
          authorityGeneration:
            "55555555-5555-4555-8555-555555555555",
        },
      }),
      /Duplicate primary key/
    );

    assert.equal(records.size, 1);
  });

  const invalidAuthorities: Array<
    [string, Record<string, unknown>]
  > = [
    ["campaign ID", { campaignRequestId: "invalid" }],
    ["generation", { authorityGeneration: "invalid" }],
    ["claim ID", { registrationClaimId: "invalid" }],
    ["executive", { adminUserId: 8 }],
    ["member", { memberId: 9999 }],
    ["recipient", { recipientEmail: "other@example.invalid" }],
    ["approval", { approvalId: "unrelated-approval" }],
    ["identity collision", {
      authorityGeneration:
        campaignAuthority.campaignRequestId,
    }],
    ["invalid administrator", { adminUserId: 0 }],
    ["uppercase recipient", {
      recipientEmail: "MEMBER@example.invalid",
    }],
    ["header injection", {
      recipientEmail: "member@example.invalid\r\nBcc: other@example.invalid",
    }],
  ];

  for (const [label, patch] of invalidAuthorities) {
    it(`rejects substituted ${label} before insertion`, async () => {
      const { db, records } = mockDb();

      await assert.rejects(
        reserveSkipperSend(db, {
          ...campaignInput,
          campaignAuthority: {
            ...campaignAuthority,
            ...patch,
          },
        }),
        /Invalid campaign reservation authority|Campaign reservation ownership mismatch/
      );

      assert.equal(records.size, 0);
    });
  }

  it("requires automatic registration ownership", async () => {
    const { db, records } = mockDb();

    await assert.rejects(
      reserveSkipperSend(db, {
        ...campaignInput,
        automaticRegistration: undefined,
      }),
      /Campaign reservation ownership mismatch/
    );

    assert.equal(records.size, 0);
  });

  it("rejects a substituted registration claim", async () => {
    const { db, records } = mockDb();

    await assert.rejects(
      reserveSkipperSend(db, {
        ...campaignInput,
        automaticRegistration: {
          claimId:
            "44444444-4444-4444-8444-444444444444",
          authorizedBy: 7,
        },
      }),
      /Campaign reservation ownership mismatch/
    );

    assert.equal(records.size, 0);
  });

  it("rejects a substituted registration owner", async () => {
    const { db, records } = mockDb();

    await assert.rejects(
      reserveSkipperSend(db, {
        ...campaignInput,
        automaticRegistration: {
          claimId: campaignClaimId,
          authorizedBy: 8,
        },
      }),
      /Campaign reservation ownership mismatch/
    );

    assert.equal(records.size, 0);
  });

  it("rejects campaign authority for follow-up messages", async () => {
    const { db, records } = mockDb();

    await assert.rejects(
      reserveSkipperSend(db, {
        ...campaignInput,
        purpose: "follow_up",
      }),
      /Campaign reservation ownership mismatch/
    );

    assert.equal(records.size, 0);
  });

  it("rejects mixed registration and reply authority", async () => {
    const { db, records } = mockDb();

    await assert.rejects(
      reserveSkipperSend(db, {
        ...campaignInput,
        automaticReply: {
          incomingId: "a".repeat(64),
          authorizedBy: 7,
          gmailThreadId: "synthetic-thread",
        },
      }),
      /Campaign reservation ownership mismatch/
    );

    assert.equal(records.size, 0);
  });

  it("rejects promotional attachments in initial outreach", async () => {
    const { db, records } = mockDb();

    await assert.rejects(
      reserveSkipperSend(db, {
        ...campaignInput,
        promotionalAttachment: {
          assetId: "introduction",
          filename: "introduction.jpg",
          sha256: "a".repeat(64),
        },
      }),
      /Campaign reservation ownership mismatch/
    );

    assert.equal(records.size, 0);
  });

  it("rejects malformed campaign authority", async () => {
    const { db, records } = mockDb();

    await assert.rejects(
      reserveSkipperSend(db, {
        ...campaignInput,
        campaignAuthority:
          null as unknown as typeof campaignAuthority,
      }),
      /Invalid campaign reservation authority/
    );

    assert.equal(records.size, 0);
  });

  it("fails closed when campaign reservation storage fails", async () => {
    const { db, records } = mockDb(true);

    await assert.rejects(
      reserveSkipperSend(db, campaignInput),
      /Database unavailable/
    );

    assert.equal(records.size, 0);
  });

  it("permits only one concurrent initial reservation", async () => {
    const { db, records } = mockDb();

    const results = await Promise.allSettled([
      reserveSkipperSend(db, campaignInput),
      reserveSkipperSend(db, campaignInput),
      reserveSkipperSend(db, input),
    ]);

    assert.equal(
      results.filter(r => r.status === "fulfilled").length,
      1
    );

    assert.equal(
      results.filter(r => r.status === "rejected").length,
      2
    );

    assert.equal(records.size, 1);
  });
});
