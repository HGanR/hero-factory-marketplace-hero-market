import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Module = require("node:module");

delete process.env.DATABASE_URL;
process.env.SKIPPER_OUTREACH_SEND_ENABLED = "false";

let tokenCalls = 0;
let networkCalls = 0;
let reservationCalls = 0;
let queries = 0;
let authorityClaims = 0;
let authorityReads = 0;
let simulation = false;
let outcome = "accepted";
let updates: any[] = [];
let reserved: any = null;

Object.assign(process.env, {
  SKIPPER_GOOGLE_CLIENT_ID: "synthetic-client",
  SKIPPER_GOOGLE_CLIENT_SECRET: "synthetic-secret",
  SKIPPER_OUTREACH_AGENT_ID: "skipper-test-agent",
  SKIPPER_OUTREACH_MAILBOX: "skipper@example.invalid",
  SKIPPER_GOOGLE_REDIRECT_URI:
    "https://example.invalid/api/agent-plugins/oauth/google/callback",
});

let approval: any;
let member: any;
let history: any[];

const payload = {
  memberId: 7,
  recipientEmail: "member@example.invalid",
  subject: "Membership follow-up",
  bodyText: "Thank you for registering.",
  purpose: "initial_outreach",
};

const fakeDb = {
  select() {
    const index = queries++;
    const rows =
      index === 0
        ? (approval ? [{ ...approval }] : [])
        : index === 1
          ? (approval ? [{ ...approval }] : [])
          : index === 2
            ? (member ? [member] : [])
            : history;

    if (index === 0) authorityReads++;

    return {
      from() {
        return {
          where() {
            return {
              async limit() {
                return rows;
              },
              then(resolve: any, reject: any) {
                return Promise.resolve(rows)
                  .then(resolve, reject);
              },
            };
          },
        };
      },
    };
  },
  update() {
    return {
      set(values: any) {
        return {
          async where() {
            if (values.status === "approved") {
              if (
                !approval ||
                approval.status !== "pending" ||
                approval.executedAt !== null
              ) {
                return [{ affectedRows: 0 }];
              }

              authorityClaims++;
              approval = {
                ...approval,
                status: "approved",
              };

              return [{ affectedRows: 1 }];
            }

            if (outcome === "storage-failure") {
              throw new Error("Simulated storage failure");
            }
            updates.push(values);
            return [{ affectedRows: 1 }];
          },
        };
      },
    };
  },
  insert() {
    return {
      async values() {
        return {};
      },
    };
  },
};

const originalLoad = Module._load;

Module._load = function(
  request: string,
  ...args: any[]
) {
  if (request === "@/lib/db") {
    return {
      getDb: async () => {
        throw new Error("TEST GUARD: Real DB prohibited");
      },
    };
  }

  if (request === "@/lib/agent-plugins/google-token") {
    return {
      getValidSkipperGoogleAccessToken: async () => {
        tokenCalls++;
        if (simulation) {
          return outcome === "missing-token"
            ? null : "synthetic-access-token";
        }
        throw new Error("TEST GUARD: Token access prohibited");
      },
    };
  }

  if (
    request.endsWith("skipper-send-reservation") ||
    request.endsWith("skipper-send-reservation.ts")
  ) {
    return {
      reserveSkipperSend: async (_db: any, input: any) => {
        reservationCalls++;

        if (simulation) {
          if (outcome === "reservation-failure") {
            throw new Error("Simulated reservation failure");
          }
          reserved = input;
          return "synthetic-reservation";
        }

        throw new Error("TEST GUARD: Reservation prohibited");
      },
    };
  }

  return originalLoad.call(this, request, ...args);
};

const simulatedFetch: typeof fetch = async (input, init) => {
  networkCalls++;

  if (!simulation) {
    throw new Error("TEST GUARD: External HTTP prohibited");
  }

  assert.equal(
    String(input),
    "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
  );
  assert.equal(init?.method, "POST");
  assert.equal(reservationCalls, 1);
  assert.ok(reserved);

  const headers = new Headers(init?.headers);
  assert.equal(
    headers.get("authorization"),
    "Bearer synthetic-access-token"
  );

  const request = JSON.parse(String(init?.body));
  const mime = Buffer.from(
    request.raw, "base64url"
  ).toString("utf8");

  assert.ok(mime.startsWith(
    "To: " + payload.recipientEmail + "\r\n"
  ));

  const subjectLine = mime
    .split("\r\n")
    .find(line => line.startsWith("Subject: "));

  const expectedSubject =
    "Subject: =?UTF-8?B?" +
    Buffer.from(payload.subject, "utf8").toString("base64") +
    "?=";

  assert.equal(subjectLine, expectedSubject);

  const body = mime.split("\r\n\r\n")[1];

  assert.equal(
    Buffer.from(body, "base64").toString("utf8"),
    payload.bodyText
  );

  if (outcome === "timeout") {
    throw new Error("Simulated provider timeout");
  }

  if (outcome === "provider-rejection") {
    return Response.json(
      { error: "synthetic rejection" },
      { status: 503 }
    );
  }

  return Response.json({
    id: "synthetic-gmail-message",
    threadId: "synthetic-gmail-thread",
  });
};

globalThis.fetch = async (input, init) => {
  try {
    return await simulatedFetch(input, init);
  } catch (error) {
    if (simulation && outcome === "accepted") {
      console.error("SIMULATED FETCH FAILURE:", error);
    }
    throw error;
  }
};

async function execute(input: any = payload) {
  const mod = await import("./executive-action-executors");

  const {
    claimPersistedExecutionAuthority,
  } = await import("./executive-persisted-authority");

  const reviewedApproval = {
    id: "test-approval",
    adminUserId: 1,
    proposedAction: "sendMemberOutreachEmail",
    targetType: "member",
    targetId: "7",
    status: "pending",
    executedAt: null,
    payloadJson: JSON.stringify(input),
  };

  const authority = await claimPersistedExecutionAuthority(
    fakeDb as any,
    {
      adminUserId: 1,
      reviewedApproval,
    }
  );

  if (!authority) {
    return {
      ok: false,
      status: "failed",
      message: "Current executive approval or approved message could not be verified.",
    };
  }

  return mod.executeExecutiveAuthorizedAction(
    fakeDb as any,
    {
      adminUserId: 1,
      authority,
    }
  );
}

function assertNoTransmission() {
  assert.equal(tokenCalls, 0);
  assert.equal(networkCalls, 0);
  assert.equal(reservationCalls, 0);
}

describe("SKIPPER outreach execution security", () => {
  beforeEach(() => {
    simulation = false;
    queries = 0;
    authorityClaims = 0;
    authorityReads = 0;
    tokenCalls = 0;
    networkCalls = 0;
    reservationCalls = 0;

    approval = {
      id: "test-approval",
      adminUserId: 1,
      status: "pending",
      proposedAction: "sendMemberOutreachEmail",
      targetType: "member",
      targetId: "7",
      executedAt: null,
      payloadJson: JSON.stringify(payload),
    };

    member = {
      email: payload.recipientEmail,
    };

    history = [];

    process.env.SKIPPER_OUTREACH_SEND_ENABLED = "false";
  });

  it("rejects fabricated execution authority", async () => {
    const mod = await import("./executive-action-executors");

    await assert.rejects(
      mod.executeExecutiveAuthorizedAction(
        fakeDb as any,
        {
          adminUserId: 1,
          authority: { approvalId: "test-approval" },
        }
      ),
      /valid execution authority/i
    );

    assert.equal(queries, 0);
    assert.equal(authorityClaims, 0);
    assertNoTransmission();
  });

  it("rejects another administrator's approval", async () => {
    approval.adminUserId = 2;

    const result = await execute();

    assert.equal(result.ok, false);
    assert.equal(authorityClaims, 0);
    assertNoTransmission();
  });

  it("rejects already claimed approvals", async () => {
    approval.status = "approved";

    const result = await execute();

    assert.equal(result.ok, false);
    assert.equal(authorityClaims, 0);
    assertNoTransmission();
  });

  it("rejects missing approval", async () => {
    approval = null;

    const result = await execute();

    assert.equal(result.ok, false);
    assert.match(result.message, /current executive approval/i);
    assertNoTransmission();
  });

  it("rejects previously executed approval", async () => {
    approval.executedAt = new Date();

    const result = await execute();

    assert.equal(result.ok, false);
    assert.match(result.message, /current executive approval/i);
    assertNoTransmission();
  });

  it("rejects modified approved content", async () => {
    const result = await execute({
      ...payload,
      bodyText: "Unauthorized replacement message.",
    });

    assert.equal(result.ok, false);
    assert.match(result.message, /approved message/i);
    assertNoTransmission();
  });

  it("rejects substituted recipients", async () => {
    member.email = "other@example.invalid";

    const result = await execute();

    assert.equal(result.ok, false);
    assert.match(result.message, /registered member address/i);
    assertNoTransmission();
  });

  it("rejects missing member records", async () => {
    member = null;

    const result = await execute();

    assert.equal(result.ok, false);
    assert.match(result.message, /registered member address/i);
    assertNoTransmission();
  });

  it("rejects addresses with recorded delivery bounces", async () => {
    history = [{ status: "BOUNCED" }];

    const result = await execute();

    assert.equal(result.ok, false);
    assert.match(result.message, /bounce/i);
    assertNoTransmission();
  });

  it("rejects duplicate pending outreach", async () => {
    history = [{
      status: "PENDING",
      emailType: "SKIPPER_OUTREACH",
    }];

    const result = await execute();

    assert.equal(result.ok, false);
    assert.match(result.message, /existing outreach/i);
    assertNoTransmission();
  });

  it("rejects duplicate sent outreach", async () => {
    history = [{
      status: "SENT",
      emailType: "SKIPPER_OUTREACH",
    }];

    const result = await execute();

    assert.equal(result.ok, false);
    assert.match(result.message, /existing outreach/i);
    assertNoTransmission();
  });

  it("enforces disabled transmission despite valid approval", async () => {
    const result = await execute();

    assert.equal(result.ok, false);
    assert.equal(result.status, "not_configured");
    assert.match(result.message, /transmission is disabled/i);
    assertNoTransmission();
  });
});


describe("SKIPPER simulated transmission", () => {
  beforeEach(() => {
    simulation = true;
    outcome = "accepted";
    queries = 0;
    authorityClaims = 0;
    authorityReads = 0;
    tokenCalls = 0;
    networkCalls = 0;
    reservationCalls = 0;
    updates = [];
    reserved = null;

    approval = {
      id: "test-approval",
      adminUserId: 1,
      status: "pending",
      proposedAction: "sendMemberOutreachEmail",
      targetType: "member",
      targetId: "7",
      executedAt: null,
      payloadJson: JSON.stringify(payload),
    };

    member = { email: payload.recipientEmail };
    history = [];

    process.env.SKIPPER_OUTREACH_SEND_ENABLED = "true";
  });

  it("transmits approved content and records Gmail identifiers", async () => {
    const result = await execute();

    if (!result.ok) {
      console.error("SIMULATION DIAGNOSTICS:", {
        result,
        tokenCalls,
        reservationCalls,
        networkCalls,
        updates,
        reserved,
      });
    }

    assert.equal(result.ok, true, result.message);
    assert.equal(result.status, "executed");
    assert.equal(authorityReads, 1);
    assert.equal(authorityClaims, 1);
    assert.equal(tokenCalls, 1);
    assert.equal(reservationCalls, 1);
    assert.equal(networkCalls, 1);

    assert.equal(reserved.approvalId, "test-approval");
    assert.equal(reserved.recipientEmail, payload.recipientEmail);
    assert.equal(reserved.bodyText, payload.bodyText);

    assert.equal(updates.length, 1);
    assert.equal(updates[0].status, "SENT");

    const metadata = JSON.parse(updates[0].metadata);
    assert.equal(metadata.gmailMessageId, "synthetic-gmail-message");
    assert.equal(metadata.gmailThreadId, "synthetic-gmail-thread");
    assert.equal(metadata.reconciliationRequired, false);
  });

  it("blocks transmission when mailbox credentials are unavailable", async () => {
    outcome = "missing-token";

    const result = await execute();

    assert.equal(result.ok, false);
    assert.equal(tokenCalls, 1);
    assert.equal(reservationCalls, 0);
    assert.equal(networkCalls, 0);
  });

  it("blocks transmission when reservation storage fails", async () => {
    outcome = "reservation-failure";

    const result = await execute();

    assert.equal(result.ok, false);
    assert.equal(reservationCalls, 1);
    assert.equal(networkCalls, 0);
    assert.equal(updates.length, 0);
  });

  for (const failure of [
    "timeout",
    "provider-rejection",
    "storage-failure",
  ]) {
    it("requires reconciliation after " + failure, async () => {
      outcome = failure;

      const result = await execute();

      assert.equal(result.ok, false);
      assert.match(result.message, /manual reconciliation/i);
      assert.equal(reservationCalls, 1);
      assert.equal(networkCalls, 1);
      assert.equal(updates.length, 0);
      assert.ok(reserved);
    });
  }
});
