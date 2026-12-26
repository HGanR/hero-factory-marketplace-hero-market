import { Buffer } from "node:buffer";
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";
import { createHash } from "node:crypto";
import ts from "typescript";
import {
  isSkipperCampaignTransmissionAuthority,
} from "./skipper-campaign-transmission-authority";

import {
  evaluateSkipperRecoveryEvidence,
} from "./skipper-commercial-recovery-policy";

const root = join(
  process.cwd(),
  "src/lib/executive-agent"
);

const claimId =
  "11111111-1111-4111-8111-111111111111";

const incomingId = "a".repeat(64);
const recipient = "member@example.invalid";
const agentId = "synthetic-skipper";

const registrationTarget = {
  workflow: "registration_outreach",
  memberId: 42,
  claimId,
};

const replyTarget = {
  workflow: "incoming_reply",
  incomingId,
  claimId,
};

function loadActual(
  filename: string,
  dependencies: Record<string, unknown>
) {
  const compiled = ts.transpileModule(
    readFileSync(join(root, filename), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
      reportDiagnostics: true,
    }
  );

  assert.equal(
    compiled.diagnostics?.filter(
      d => d.category === ts.DiagnosticCategory.Error
    ).length ?? 0,
    0
  );

  const module = { exports: {} as any };

  const digestCompiled = ts.transpileModule(
    readFileSync(
      join(
        process.cwd(),
        "src/lib/executive-agent",
        "skipper-commercial-recovery-digest.ts"
      ),
      "utf8"
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
      reportDiagnostics: true,
    }
  );

  assert.equal(
    digestCompiled.diagnostics?.filter(
      d => d.category === ts.DiagnosticCategory.Error
    ).length ?? 0,
    0
  );

  let digestExports: unknown;

  const context = createContext({
    Buffer,
    module,
    exports: module.exports,
    Date,
    AbortSignal,
    AbortController,
    require(name: string) {
        if (name === "./skipper-commercial-recovery-digest") {
          return digestExports;
        }
        if (name === "node:crypto") {
          return { createHash };
        }
        if (name === "server-only") {
          return {};
        }
      if (!Object.prototype.hasOwnProperty.call(
        dependencies, name
      )) {
        throw new Error(
          "TEST GUARD: Unexpected dependency " + name
        );
      }
      return dependencies[name];
    },
    fetch() {
      throw new Error("TEST GUARD: Network prohibited");
    },
  });

  digestExports = runInContext(
    "(function () { const module = { exports: {} }; " +
    "const exports = module.exports;\n" +
    digestCompiled.outputText +
    "\nreturn module.exports; })()",
    context
  );

  runInContext(compiled.outputText, context, { filename });

  return module.exports;
}

async function fixture(
  reply = false,
  options: {
    databaseFailure?: boolean;
    cancelDuringRead?: boolean;
  } = {}
) {
  const target = reply
    ? replyTarget
    : registrationTarget;

  let reservation: Record<string, any> | null = null;

  const canonical = loadActual(
    "skipper-send-reservation.ts",
    {
      "server-only": {},
      "node:crypto": { createHash },
      "@/lib/db/schema": {
        emailNotifications: "synthetic-notifications",
      },
      "./skipper-campaign-transmission-authority": {
        isSkipperCampaignTransmissionAuthority,
      },
    }
  );

  const reservationId = await canonical.reserveSkipperSend(
    {
      insert(table: string) {
        assert.equal(table, "synthetic-notifications");

        return {
          async values(value: Record<string, any>) {
            reservation = value;
          },
        };
      },
    },
    {
      approvalId: "standing-" + claimId,
      memberId: 42,
      recipientEmail: recipient,
      subject: "Synthetic test",
      bodyText: "Synthetic test only",
      purpose: reply ? "follow_up" : "initial_outreach",
      ...(reply
        ? {
            automaticReply: {
              incomingId,
              authorizedBy: 1,
              gmailThreadId: "synthetic-thread",
            },
          }
        : {
            automaticRegistration: {
              claimId,
              authorizedBy: 1,
            },
          }),
    }
  );

  assert.ok(reservation);

  const stored = reservation as Record<string, any>;

  const meta: Record<string, unknown> = {
    ...JSON.parse(stored.metadata),
    gmailMessageId: "synthetic-outbound",
    gmailThreadId: "synthetic-thread",
    reconciliationRequired: false,
  };

  const row: Record<string, any> = {
    queueStatus: "review",
    claimId,
    claimedAt: new Date("2026-12-15T04:00:00Z"),
    memberId: 42,
    currentMemberId: 42,
    expectedRecipient: recipient,
    currentRecipient: recipient,
    queueReservationId: reservationId,
    notificationId: stored.id,
    notificationMemberId: stored.userId,
    notificationRecipient: stored.recipientEmail,
    notificationType: stored.emailType,
    notificationStatus: "SENT",
    notificationMetadata: JSON.stringify(meta),
    sentAt: new Date("2026-12-15T04:01:00Z"),
    incomingId,
    incomingMemberId: 42,
    incomingAgentId: agentId,
    incomingMessageId: "synthetic-inbound",
    incomingThreadId: "synthetic-thread",
    incomingClassification: "THREAD_ADDRESS_MATCH",
    queueAgentId: agentId,
    queueMessageId: "synthetic-inbound",
    queueThreadId: "synthetic-thread",
  };

  const controller = new AbortController();
  const queries: string[] = [];
  const lockedQueries: string[] = [];
  let connectionCalls = 0;

  let rows: unknown = [row];

  const identity = loadActual(
    "skipper-correspondence-identity.ts",
    {
      "server-only": {},
      "node:crypto": { createHash },
    }
  );

  const loader = loadActual(
    "skipper-commercial-recovery-evidence.ts",
    {
      "server-only": {},
      "node:crypto": { createHash },

      "drizzle-orm": {
        sql(
          strings: TemplateStringsArray,
          ...parameters: unknown[]
        ) {
          let text = strings[0];
          const values: unknown[] = [];

          for (let index = 0; index < parameters.length; index++) {
            const parameter = parameters[index];

            if (
              parameter &&
              typeof parameter === "object" &&
              "text" in parameter &&
              "parameters" in parameter
            ) {
              const nested = parameter as {
                text: string;
                parameters: unknown[];
              };

              text += nested.text;
              values.push(...nested.parameters);
            } else {
              text += "?";
              values.push(parameter);
            }

            text += strings[index + 1];
          }

          return { text, parameters: values };
        },
      },

      "./skipper-commercial-db": {
        async withSkipperCommercialDb(
          operation: (db: unknown) => Promise<unknown>,
          signal?: AbortSignal
        ) {
          connectionCalls++;
          assert.equal(signal, controller.signal);
          signal?.throwIfAborted();

          if (options.databaseFailure) {
            throw new Error("Synthetic database failure");
          }

          return operation({
            async execute(query: {
              text: string;
              parameters: unknown[];
            }) {
              assert.match(query.text, /^\s*SELECT\b/i);

              assert.doesNotMatch(
                query.text,
                /\b(UPDATE|INSERT|DELETE|REPLACE|ALTER|DROP|TRUNCATE)\b/i
              );

              assert.deepEqual(
                Array.from(query.parameters),
                [
                  reservationId,
                  reply ? incomingId : 42,
                  claimId,
                ]
              );

              assert.doesNotMatch(
                query.text,
                /\bFOR\s+UPDATE\b/i
              );

              queries.push(query.text);

              if (options.cancelDuringRead) {
                controller.abort();
              }

              return [rows, []];
            },
          });
        },
      },

      "./skipper-commercial-recovery-policy": {
        evaluateSkipperRecoveryEvidence,
      },

      "./skipper-correspondence-identity": identity,

      "./skipper-google-config": {
        getSkipperGoogleConfig() {
          return { agentId };
        },
      },
    }
  );

  return {
    row,
    meta,
    queries,
    controller,
    lockedQueries,

    connectionCalls() {
      return connectionCalls;
    },

    async runLocked(customTarget: unknown = target) {
      return loader.inspectLockedSkipperRecoveryEvidence(
        {
          async execute(query: {
            text: string;
            parameters: unknown[];
          }) {
            assert.match(query.text, /^\s*SELECT\b/i);
            assert.match(query.text, /FOR\s+UPDATE\s*$/i);

            assert.deepEqual(
              Array.from(query.parameters),
              [
                reservationId,
                reply ? incomingId : 42,
                claimId,
              ]
            );

            lockedQueries.push(query.text);

            if (options.databaseFailure) {
              throw new Error("Synthetic database failure");
            }

            if (options.cancelDuringRead) {
              controller.abort();
            }

            return [rows, []];
          },
        },
        customTarget,
        controller.signal
      );
    },

    setRows(value: unknown) {
      rows = value;
    },

    setMetadata(value: Record<string, unknown>) {
      row.notificationMetadata = JSON.stringify(value);
    },

    async run(customTarget: unknown = target) {
      return loader.loadSkipperCommercialRecoveryEvidence(
        customTarget,
        controller.signal
      );
    },
  };
}

function assertReadOnly(result: any) {
  assert.equal(result.mode, "read_only");
  assert.equal(result.mutationAuthorized, false);
  assert.equal(result.ownershipReleased, false);
  assert.equal(result.messagesSent, 0);
  assert.equal(
    result.historicalAuthorizationIndependentlyVerified,
    false
  );
  assert.equal(
    result.transactionalRevalidationRequired,
    true
  );
  assert.equal(
    result.decision.automaticRetryAllowed,
    false
  );
  assert.equal(result.decision.transmissionAllowed, false);
  assert.equal(
    result.decision.ownershipReleaseAllowed,
    false
  );
}

for (const reply of [false, true]) {
  test(
    "canonical reservation matches " +
      (reply ? "incoming reply" : "registration"),
    async () => {
      const f = await fixture(reply);
      const result = await f.run();

      assert.equal(
        result.decision.action,
        reply
          ? "hold_for_reconciliation"
          : "finalize_confirmed_delivery"
      );

      assertReadOnly(result);
      assert.equal(f.queries.length, 1);

      assert.match(
        f.queries[0],
        reply
          ? /FROM skipper_incoming_reply_queue/
          : /FROM skipper_registration_outreach_queue/
      );
    }
  );
}

const conflicts: [string, unknown][] = [
  ["claimId", "different-claim"],
  ["queueReservationId", "different-reservation"],
  ["notificationId", "different-reservation"],
  ["notificationMemberId", 43],
  ["currentMemberId", 43],
  ["notificationRecipient", "other@example.invalid"],
  ["currentRecipient", "other@example.invalid"],
  ["notificationType", "OTHER"],
];

for (const [field, value] of conflicts) {
  test("rejects conflicting " + field, async () => {
    const f = await fixture();
    f.row[field] = value;

    const result = await f.run();

    assert.equal(
      result.decision.action,
      "reject_inconsistent_evidence"
    );

    assertReadOnly(result);
  });
}

const metadataConflicts: [string, unknown][] = [
  ["approvalId", "incorrect-approval"],
  ["authorizedBy", 0],
  ["authorizationMode", "individual_approval"],
  ["registrationClaimId", "different-claim"],
  ["purpose", "follow_up"],
];

for (const [field, value] of metadataConflicts) {
  test("rejects invalid metadata " + field, async () => {
    const f = await fixture();

    f.setMetadata({
      ...f.meta,
      [field]: value,
    });

    const result = await f.run();

    assert.equal(
      result.decision.action,
      "reject_inconsistent_evidence"
    );

    assertReadOnly(result);
  });
}

const replyConflicts: [string, unknown][] = [
  ["incomingId", "b".repeat(64)],
  ["incomingMemberId", 43],
  ["incomingAgentId", "different-agent"],
  ["queueAgentId", "different-agent"],
  ["queueMessageId", "different-message"],
  ["queueThreadId", "different-thread"],
  ["incomingClassification", "UNMATCHED"],
];

for (const [field, value] of replyConflicts) {
  test("rejects reply conflict " + field, async () => {
    const f = await fixture(true);
    f.row[field] = value;

    const result = await f.run();

    assert.equal(
      result.decision.action,
      "reject_inconsistent_evidence"
    );

    assertReadOnly(result);
  });
}

test("rejects outbound message equal to incoming message", async () => {
  const f = await fixture(true);

  f.setMetadata({
    ...f.meta,
    gmailMessageId: f.row.incomingMessageId,
  });

  const result = await f.run();

  assert.equal(
    result.decision.action,
    "reject_inconsistent_evidence"
  );

  assertReadOnly(result);
});

test("missing reservation retains hold", async () => {
  const f = await fixture();

  f.row.notificationId = null;
  f.row.queueReservationId = null;

  const result = await f.run();

  assert.equal(
    result.decision.action,
    "hold_for_reconciliation"
  );

  assertReadOnly(result);
});

test("pending reply reservation retains hold", async () => {
  const f = await fixture(true);

  f.row.notificationStatus = "PENDING";

  f.setMetadata({
    ...f.meta,
    gmailMessageId: null,
    reconciliationRequired: true,
  });

  const result = await f.run();

  assert.equal(
    result.decision.action,
    "hold_for_reconciliation"
  );

  assertReadOnly(result);
});

test("malformed metadata cannot authorize recovery", async () => {
  const f = await fixture();

  f.row.notificationMetadata = "{invalid-json";

  const result = await f.run();

  assert.equal(
    result.decision.action,
    "reject_inconsistent_evidence"
  );

  assertReadOnly(result);
});

test("invalid acceptance timestamp retains hold", async () => {
  const f = await fixture();
  f.row.sentAt = "invalid-date";

  const result = await f.run();

  assert.equal(
    result.decision.action,
    "hold_for_reconciliation"
  );

  assertReadOnly(result);
});

test("acceptance before claim retains hold", async () => {
  const f = await fixture();

  f.row.sentAt = new Date(
    "2026-12-15T03:59:00Z"
  );

  const result = await f.run();

  assert.equal(
    result.decision.action,
    "hold_for_reconciliation"
  );

  assertReadOnly(result);
});

test("uncleared reconciliation retains hold", async () => {
  const f = await fixture();

  f.setMetadata({
    ...f.meta,
    reconciliationRequired: true,
  });

  const result = await f.run();

  assert.equal(
    result.decision.action,
    "hold_for_reconciliation"
  );

  assertReadOnly(result);
});

test("missing database record fails closed", async () => {
  const f = await fixture();
  f.setRows([]);

  await assert.rejects(
    f.run(),
    /Unique recovery evidence unavailable/
  );
});

test("duplicate database records fail closed", async () => {
  const f = await fixture();
  f.setRows([f.row, f.row]);

  await assert.rejects(
    f.run(),
    /Unique recovery evidence unavailable/
  );
});

test("database failure propagates without recovery", async () => {
  const f = await fixture(false, {
    databaseFailure: true,
  });

  await assert.rejects(
    f.run(),
    /Synthetic database failure/
  );

  assert.equal(f.queries.length, 0);
});

test("pre-cancellation prevents database access", async () => {
  const f = await fixture();
  f.controller.abort();

  await assert.rejects(f.run());
  assert.equal(f.queries.length, 0);
});

test("cancellation during read prevents classification", async () => {
  const f = await fixture(false, {
    cancelDuringRead: true,
  });

  await assert.rejects(f.run());
  assert.equal(f.queries.length, 1);
});

test("legacy claim without UUID is rejected before database access", async () => {
  const f = await fixture();

  await assert.rejects(
    f.run({
      ...registrationTarget,
      claimId: "",
    }),
    /Invalid recovery target/
  );

  assert.equal(f.queries.length, 0);
});

for (const reply of [false, true]) {
  test(
    "locked inspection uses supplied transaction: " +
      (reply ? "incoming reply" : "registration"),
    async () => {
      const f = await fixture(reply);
      const result = await f.runLocked();

      assert.equal(
        result.decision.action,
        reply
          ? "hold_for_reconciliation"
          : "finalize_confirmed_delivery"
      );

      assertReadOnly(result);
      assert.equal(f.connectionCalls(), 0);
      assert.equal(f.queries.length, 0);
      assert.equal(f.lockedQueries.length, 1);

      assert.match(
        f.lockedQueries[0],
        /FOR\s+UPDATE\s*$/i
      );
    }
  );
}

test("public inspection never requests row locks", async () => {
  const f = await fixture();

  await f.run();

  assert.equal(f.connectionCalls(), 1);
  assert.equal(f.lockedQueries.length, 0);
  assert.equal(f.queries.length, 1);

  assert.doesNotMatch(
    f.queries[0],
    /\bFOR\s+UPDATE\b/i
  );
});

test("locked inspection revalidates changed evidence", async () => {
  const f = await fixture();

  const first = await f.run();

  assert.equal(
    first.decision.action,
    "finalize_confirmed_delivery"
  );

  f.row.notificationRecipient =
    "changed@example.invalid";

  const locked = await f.runLocked();

  assert.equal(
    locked.decision.action,
    "reject_inconsistent_evidence"
  );

  assertReadOnly(locked);
  assert.equal(f.connectionCalls(), 1);
  assert.equal(f.lockedQueries.length, 1);
});

test("locked inspection holds missing reservation", async () => {
  const f = await fixture();

  f.row.notificationId = null;
  f.row.queueReservationId = null;

  const result = await f.runLocked();

  assert.equal(
    result.decision.action,
    "hold_for_reconciliation"
  );

  assertReadOnly(result);
});

test("locked inspection holds pending reply", async () => {
  const f = await fixture(true);

  f.row.notificationStatus = "PENDING";

  f.setMetadata({
    ...f.meta,
    gmailMessageId: null,
    reconciliationRequired: true,
  });

  const result = await f.runLocked();

  assert.equal(
    result.decision.action,
    "hold_for_reconciliation"
  );

  assertReadOnly(result);
});

test("locked inspection rejects duplicate records", async () => {
  const f = await fixture();

  f.setRows([f.row, f.row]);

  await assert.rejects(
    f.runLocked(),
    /Unique recovery evidence unavailable/
  );

  assert.equal(f.connectionCalls(), 0);
});

test("locked inspection rejects missing records", async () => {
  const f = await fixture();

  f.setRows([]);

  await assert.rejects(
    f.runLocked(),
    /Unique recovery evidence unavailable/
  );
});

test("locked inspection propagates database failure", async () => {
  const f = await fixture(false, {
    databaseFailure: true,
  });

  await assert.rejects(
    f.runLocked(),
    /Synthetic database failure/
  );

  assert.equal(f.connectionCalls(), 0);
});

test("locked inspection honors pre-cancellation", async () => {
  const f = await fixture();

  f.controller.abort();

  await assert.rejects(f.runLocked());

  assert.equal(f.lockedQueries.length, 0);
  assert.equal(f.connectionCalls(), 0);
});

test("locked inspection honors cancellation during read", async () => {
  const f = await fixture(false, {
    cancelDuringRead: true,
  });

  await assert.rejects(f.runLocked());

  assert.equal(f.lockedQueries.length, 1);
  assert.equal(f.connectionCalls(), 0);
});

test("locked inspection rejects legacy claim before SQL", async () => {
  const f = await fixture();

  await assert.rejects(
    f.runLocked({
      ...registrationTarget,
      claimId: "",
    }),
    /Invalid recovery target/
  );

  assert.equal(f.lockedQueries.length, 0);
});

test("locked inspection rejects invalid queue state", async () => {
  const f = await fixture();

  f.row.queueStatus = "sent";

  await assert.rejects(
    f.runLocked(),
    /Invalid recovery queue state/
  );
});

test("pending registration without thread retains hold", async () => {
  const f = await fixture();

  f.row.notificationStatus = "PENDING";
  f.row.sentAt = null;

  const pending = { ...f.meta };

  delete pending.gmailMessageId;
  delete pending.gmailThreadId;

  pending.reconciliationRequired = true;

  f.setMetadata(pending);

  const result = await f.runLocked();

  assert.equal(
    result.decision.action,
    "hold_for_reconciliation"
  );

  assert.equal(
    result.decision.reason,
    "PROVIDER_ACCEPTANCE_UNCERTAIN"
  );

  assertReadOnly(result);
});

test("registration acceptance without thread remains incomplete", async () => {
  const f = await fixture();

  const incomplete = { ...f.meta };
  delete incomplete.gmailThreadId;

  f.setMetadata(incomplete);

  const result = await f.runLocked();

  assert.equal(
    result.decision.action,
    "hold_for_reconciliation"
  );

  assertReadOnly(result);
});

test("string administrator identifier is rejected", async () => {
  const f = await fixture();

  f.setMetadata({
    ...f.meta,
    authorizedBy: "1",
  });

  const result = await f.runLocked();

  assert.equal(
    result.decision.action,
    "reject_inconsistent_evidence"
  );

  assertReadOnly(result);
});

test("registration preserves exact mixed-case recipient", async () => {
  const f = await fixture();

  f.row.expectedRecipient = "Member@example.invalid";
  f.row.currentRecipient = "Member@example.invalid";
  f.row.notificationRecipient = "Member@example.invalid";

  const result = await f.runLocked();

  assert.equal(
    result.decision.action,
    "finalize_confirmed_delivery"
  );

  assertReadOnly(result);
});

test("registration rejects changed recipient capitalization", async () => {
  const f = await fixture();

  f.row.notificationRecipient = "Member@example.invalid";

  const result = await f.runLocked();

  assert.equal(
    result.decision.action,
    "reject_inconsistent_evidence"
  );

  assertReadOnly(result);
});

test("deterministic reservation with missing queue binding is rejected", async () => {
  const f = await fixture();

  f.row.queueReservationId = null;

  const result = await f.runLocked();

  assert.equal(
    result.decision.action,
    "reject_inconsistent_evidence"
  );

  assertReadOnly(result);
});

test("atomic reply inconsistency never permits routine finalization", async () => {
  const f = await fixture(true);

  const result = await f.runLocked();

  assert.equal(
    result.decision.action,
    "hold_for_reconciliation"
  );

  assert.equal(
    result.decision.reason,
    "ATOMIC_REPLY_STATE_INCONSISTENT"
  );

  assertReadOnly(result);
});

test("non-string incoming identity is rejected before SQL", async () => {
  const f = await fixture(true);

  await assert.rejects(
    f.runLocked({
      ...replyTarget,
      incomingId: [incomingId],
    }),
    /Invalid incoming recovery identity/
  );

  assert.equal(f.lockedQueries.length, 0);
});

test("reservation lookup uses independent identity", async () => {
  const f = await fixture();

  await f.runLocked();

  assert.match(
    f.lockedQueries[0],
    /ON BINARY e\.id = \?/
  );

  assert.doesNotMatch(
    f.lockedQueries[0],
    /ON e\.id = q\.reservationId/
  );
});

// Integrated fingerprint security regression.
// Actual evidence loader and canonical digest implementation.

function assertIntegratedDeliveryDigest(result: any) {
  assert.match(result.evidenceDigest, /^[a-f0-9]{64}$/);
  assert.equal(result.evidenceProjectionVersion, 1);
  assertReadOnly(result);
}

for (const reply of [false, true]) {
  const workflow = reply ? "reply" : "registration";

  test("fingerprint deterministic: " + workflow, async () => {
    const f = await fixture(reply);

    const first = await f.runLocked();
    const second = await f.runLocked();

    assertIntegratedDeliveryDigest(first);
    assertIntegratedDeliveryDigest(second);

    assert.equal(first.evidenceDigest, second.evidenceDigest);
  });

  test("fingerprint excludes unrelated metadata: " + workflow, async () => {
    const f = await fixture(reply);

    const first = await f.runLocked();

    f.setMetadata({
      ...f.meta,
      unrelatedProperty: "synthetic-unrelated",
      bodyText: "synthetic-body-not-in-projection",
    });

    const second = await f.runLocked();

    assertIntegratedDeliveryDigest(second);
    assert.equal(first.evidenceDigest, second.evidenceDigest);
  });

  test("fingerprint ignores metadata key ordering: " + workflow, async () => {
    const f = await fixture(reply);

    const first = await f.runLocked();

    f.setMetadata(
      Object.fromEntries(Object.entries(f.meta).reverse())
    );

    const second = await f.runLocked();

    assertIntegratedDeliveryDigest(second);
    assert.equal(first.evidenceDigest, second.evidenceDigest);
  });

  test("fingerprint binds acceptance timestamp: " + workflow, async () => {
    const f = await fixture(reply);

    const first = await f.runLocked();

    f.row.sentAt = new Date("2026-12-15T04:02:00Z");

    const second = await f.runLocked();

    assertIntegratedDeliveryDigest(second);
    assert.equal(first.decision.action, second.decision.action);
    assert.equal(first.decision.reason, second.decision.reason);
    assert.notEqual(first.evidenceDigest, second.evidenceDigest);
  });

  test("fingerprint binds administrator identity: " + workflow, async () => {
    const f = await fixture(reply);

    const first = await f.runLocked();

    f.setMetadata({
      ...f.meta,
      authorizedBy: 2,
    });

    const second = await f.runLocked();

    assertIntegratedDeliveryDigest(second);
    assert.equal(first.decision.action, second.decision.action);
    assert.equal(first.decision.reason, second.decision.reason);
    assert.notEqual(first.evidenceDigest, second.evidenceDigest);
  });

  test("fingerprint normalizes equivalent timestamps: " + workflow, async () => {
    const f = await fixture(reply);

    const first = await f.runLocked();

    f.row.claimedAt = "2026-12-15T04:00:00.000Z";
    f.row.sentAt = "2026-12-15T04:01:00.000Z";

    const second = await f.runLocked();

    assertIntegratedDeliveryDigest(second);
    assert.equal(first.evidenceDigest, second.evidenceDigest);
  });

  test("fingerprint binds outbound message identity: " + workflow, async () => {
    const f = await fixture(reply);

    const first = await f.runLocked();

    f.setMetadata({
      ...f.meta,
      gmailMessageId: "synthetic-outbound-changed",
    });

    const second = await f.runLocked();

    assertIntegratedDeliveryDigest(second);
    assert.equal(first.decision.action, second.decision.action);
    assert.equal(first.decision.reason, second.decision.reason);
    assert.notEqual(first.evidenceDigest, second.evidenceDigest);
  });
}

test("fingerprint binds exact registration recipient", async () => {
  const f = await fixture();

  const first = await f.runLocked();

  f.row.expectedRecipient = "Member@example.invalid";
  f.row.currentRecipient = "Member@example.invalid";
  f.row.notificationRecipient = "Member@example.invalid";

  const second = await f.runLocked();

  assertIntegratedDeliveryDigest(second);
  assert.equal(first.decision.action, second.decision.action);
  assert.notEqual(first.evidenceDigest, second.evidenceDigest);
});

test("fingerprint binds incoming thread identity", async () => {
  const f = await fixture(true);

  const first = await f.runLocked();

  f.row.incomingThreadId = "synthetic-thread-changed";
  f.row.queueThreadId = "synthetic-thread-changed";

  f.setMetadata({
    ...f.meta,
    gmailThreadId: "synthetic-thread-changed",
  });

  const second = await f.runLocked();

  assertIntegratedDeliveryDigest(second);
  assert.equal(first.decision.action, second.decision.action);
  assert.equal(first.decision.reason, second.decision.reason);
  assert.notEqual(first.evidenceDigest, second.evidenceDigest);
});

test("fingerprint separates registration and reply workflows", async () => {
  const registration = await fixture();
  const reply = await fixture(true);

  const first = await registration.runLocked();
  const second = await reply.runLocked();

  assertIntegratedDeliveryDigest(first);
  assertIntegratedDeliveryDigest(second);
  assert.notEqual(first.evidenceDigest, second.evidenceDigest);
});

test("fingerprint binds queue state", async () => {
  const f = await fixture();

  const first = await f.runLocked();

  f.row.queueStatus = "processing";

  const second = await f.runLocked();

  assertIntegratedDeliveryDigest(second);
  assert.notEqual(first.evidenceDigest, second.evidenceDigest);
});
