import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";
import ts from "typescript";

import {
  evaluateSkipperOwnershipRecovery,
} from "./skipper-commercial-ownership-recovery-policy";

const runId = "11111111-1111-4111-8111-111111111111";
const otherRunId = "22222222-2222-4222-8222-222222222222";

const counters = [
  "registrationProcessingCount",
  "registrationReviewCount",
  "replyProcessingCount",
  "replyReviewCount",
  "pendingReservationCount",
  "otherUnresolvedRunCount",
] as const;

function fixture(options: {
  databaseFailure?: boolean;
  cancelDuringRead?: boolean;
} = {}) {
  const controller = new AbortController();

  const row: Record<string, unknown> = {
    ownerId: runId,
    runId,
    runStatus: "review",
    registrationProcessingCount: 0,
    registrationReviewCount: 0,
    replyProcessingCount: 0,
    replyReviewCount: 0,
    pendingReservationCount: 0,
    otherUnresolvedRunCount: 0,
  };

  let rows: unknown = [row];
  let connections = 0;
  let calls = 0;

  const queries: string[] = [];

  const filename = join(
    process.cwd(),
    "src/lib/executive-agent",
    "skipper-commercial-ownership-recovery-evidence.ts"
  );

  const compiled = ts.transpileModule(
    readFileSync(filename, "utf8"),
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

  const dependencies: Record<string, unknown> = {
    "server-only": {},

    "drizzle-orm": {
      sql(strings: TemplateStringsArray, ...parameters: unknown[]) {
        return { text: strings.join("?"), parameters };
      },
    },

    "./skipper-commercial-db": {
      async withSkipperCommercialDb(
        operation: (db: unknown) => Promise<unknown>,
        signal?: AbortSignal
      ) {
        connections++;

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
            calls++;

            assert.match(query.text, /^\s*SELECT\b/i);

            assert.doesNotMatch(
              query.text,
              /\b(UPDATE|INSERT|DELETE|REPLACE|ALTER|DROP|TRUNCATE)\b/i
            );

            assert.doesNotMatch(query.text, /FOR\s+UPDATE/i);

            assert.deepEqual(
              Array.from(query.parameters),
              [runId]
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

    "./skipper-commercial-ownership-recovery-policy": {
      evaluateSkipperOwnershipRecovery,
    },
  };

  const context = createContext({
    Buffer,
      module,
      exports: module.exports,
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
        if (!Object.prototype.hasOwnProperty.call(dependencies, name)) {
          throw new Error("TEST GUARD: Unexpected dependency " + name);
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

  return {
    row,
    queries,
    controller,
    connections: () => connections,
    calls: () => calls,

    setRows(value: unknown) {
      rows = value;
    },

    async run(id: unknown = runId) {
      return module.exports.loadSkipperOwnershipRecoveryEvidence(
        id,
        controller.signal
      );
    },
  };
}

function protectedResult(result: any) {
  assert.equal(result.mode, "read_only");
  assert.equal(result.messagesSent, 0);

  for (const field of [
    "mutationAuthorized",
    "ownershipReleased",
    "workerQuiescenceVerified",
    "providerOperationsSettled",
    "administratorAuthorizationVerified",
    "transactionalJournalAvailable",
  ]) {
    assert.equal(result[field], false);
  }

  for (const field of [
    "ownershipReleaseAllowed",
    "automaticRetryAllowed",
    "transmissionAllowed",
  ]) {
    assert.equal(result.decision[field], false);
  }

  assert.equal(result.transactionalRevalidationRequired, true);
}

test("zero unresolved records cannot establish worker termination", async () => {
  const f = fixture();
  const result = await f.run();

  protectedResult(result);

  assert.equal(result.decision.action, "hold_ownership");
  assert.equal(result.decision.reason, "WORKER_QUIESCENCE_UNVERIFIED");
  assert.equal(result.persistedEvidence.ownerMatches, true);
  assert.equal(result.persistedEvidence.runMatches, true);
  assert.equal(f.connections(), 1);
  assert.equal(f.calls(), 1);
});

test("single query retrieves all reconciliation counters", async () => {
  const f = fixture();

  await f.run();

  const query = f.queries[0];

  for (const field of counters) {
    assert.ok(query.includes("AS " + field));
  }

  for (const table of [
    "skipper_commercial_scheduler_lock",
    "skipper_commercial_scheduler_runs",
    "skipper_registration_outreach_queue",
    "skipper_incoming_reply_queue",
    "email_notifications",
  ]) {
    assert.ok(query.includes(table));
  }

  assert.match(query, /AND BINARY runId <> \?/);
  assert.match(query, /emailType = 'SKIPPER_OUTREACH'/);
  assert.match(query, /AND status = 'PENDING'/);
  assert.equal(f.calls(), 1);
});

test("database numeric strings are normalized", async () => {
  const f = fixture();

  for (const field of counters) {
    f.row[field] = "3";
  }

  const result = await f.run();

  protectedResult(result);

  for (const field of counters) {
    assert.equal(result.persistedEvidence[field], 3);
  }
});

test("untrusted verification flags cannot override protection", async () => {
  const f = fixture();

  Object.assign(f.row, {
    executionDeadlineExpired: true,
    workerQuiescenceVerified: true,
    workerIdentityMatches: true,
    providerOperationsSettled: true,
    administratorAuthorizationVerified: true,
    transactionalJournalAvailable: true,
  });

  const result = await f.run();

  protectedResult(result);
  assert.equal(result.decision.action, "hold_ownership");
});

for (const field of counters) {
  test("preserves unresolved count: " + field, async () => {
    const f = fixture();

    f.row[field] = 2;

    const result = await f.run();

    protectedResult(result);

    assert.equal(result.persistedEvidence[field], 2);
    assert.equal(result.decision.action, "hold_ownership");
  });

  test("rejects negative count: " + field, async () => {
    const f = fixture();

    f.row[field] = -1;

    await assert.rejects(
      f.run(),
      /Invalid persisted reconciliation count/
    );
  });
}

for (const value of [
  NaN, Infinity, 0.5, Number.MAX_SAFE_INTEGER + 1,
  "1e3", "-1", "", " ", true, null, undefined,
]) {
  test("rejects malformed counter: " + String(value), async () => {
    const f = fixture();

    f.row.pendingReservationCount = value;

    await assert.rejects(
      f.run(),
      /Invalid persisted reconciliation count/
    );
  });
}

for (const field of ["ownerId", "runId"]) {
  for (const value of [otherRunId, null]) {
    test("rejects conflicting identity: " + field + " " + value, async () => {
      const f = fixture();

      f.row[field] = value;

      const result = await f.run();

      protectedResult(result);

      assert.equal(
        result.decision.action,
        "reject_inconsistent_evidence"
      );
    });
  }

  test("rejects malformed persisted identity: " + field, async () => {
    const f = fixture();

    f.row[field] = "invalid";

    await assert.rejects(
      f.run(),
      /Invalid persisted scheduler identity/
    );
  });
}

for (const status of [
  "running", "completed", "deferred", "unknown", null,
]) {
  test("retains ownership for status: " + String(status), async () => {
    const f = fixture();

    f.row.runStatus = status;

    const result = await f.run();

    protectedResult(result);

    assert.equal(result.decision.reason, "EXECUTION_NOT_IN_REVIEW");
  });
}

for (const invalid of [null, "", "invalid", 42, {}]) {
  test("rejects invalid requested identity: " + JSON.stringify(invalid), async () => {
    const f = fixture();

    await assert.rejects(
      f.run(invalid),
      /Invalid recovery execution identity/
    );

    assert.equal(f.connections(), 0);
    assert.equal(f.calls(), 0);
  });
}

test("missing scheduler row fails closed", async () => {
  const f = fixture();

  f.setRows([]);

  await assert.rejects(f.run(), /Unique scheduler evidence unavailable/);
});

test("duplicate scheduler rows fail closed", async () => {
  const f = fixture();

  f.setRows([f.row, f.row]);

  await assert.rejects(f.run(), /Unique scheduler evidence unavailable/);
});

test("malformed scheduler result fails closed", async () => {
  const f = fixture();

  f.setRows(null);

  await assert.rejects(f.run(), /Unique scheduler evidence unavailable/);
});

test("null scheduler row fails closed", async () => {
  const f = fixture();

  f.setRows([null]);

  await assert.rejects(f.run(), /Invalid scheduler evidence row/);
});

test("database failure propagates without recovery", async () => {
  const f = fixture({ databaseFailure: true });

  await assert.rejects(f.run(), /Synthetic database failure/);

  assert.equal(f.calls(), 0);
});

test("pre-cancellation prevents database access", async () => {
  const f = fixture();

  f.controller.abort();

  await assert.rejects(f.run());

  assert.equal(f.connections(), 0);
  assert.equal(f.calls(), 0);
});

test("cancellation during inspection prevents classification", async () => {
  const f = fixture({ cancelDuringRead: true });

  await assert.rejects(f.run());

  assert.equal(f.calls(), 1);
});

// Integrated scheduler fingerprint security regression.

function assertIntegratedOwnershipDigest(result: any) {
  assert.match(result.evidenceDigest, /^[a-f0-9]{64}$/);
  assert.equal(result.evidenceProjectionVersion, 1);
  protectedResult(result);
}

test("scheduler fingerprint deterministic", async () => {
  const f = fixture();

  const first = await f.run();
  const second = await f.run();

  assertIntegratedOwnershipDigest(first);
  assertIntegratedOwnershipDigest(second);

  assert.equal(first.evidenceDigest, second.evidenceDigest);
});

for (const field of counters) {
  test("scheduler fingerprint binds counter: " + field, async () => {
    const f = fixture();

    f.row[field] = 1;

    const first = await f.run();

    f.row[field] = 2;

    const second = await f.run();

    assertIntegratedOwnershipDigest(first);
    assertIntegratedOwnershipDigest(second);

    assert.equal(first.decision.action, second.decision.action);
    assert.equal(first.decision.reason, second.decision.reason);

    assert.notEqual(first.evidenceDigest, second.evidenceDigest);
  });
}

test("scheduler fingerprint normalizes numeric counters", async () => {
  const f = fixture();

  for (const field of counters) {
    f.row[field] = 3;
  }

  const first = await f.run();

  for (const field of counters) {
    f.row[field] = "3";
  }

  const second = await f.run();

  assertIntegratedOwnershipDigest(second);
  assert.equal(first.evidenceDigest, second.evidenceDigest);
});

test("scheduler fingerprint binds conflicting owner identities", async () => {
  const f = fixture();

  f.row.ownerId = otherRunId;

  const first = await f.run();

  f.row.ownerId = "33333333-3333-4333-8333-333333333333";

  const second = await f.run();

  assertIntegratedOwnershipDigest(first);
  assertIntegratedOwnershipDigest(second);

  assert.equal(first.decision.action, second.decision.action);
  assert.equal(first.decision.reason, second.decision.reason);

  assert.notEqual(first.evidenceDigest, second.evidenceDigest);
});

test("scheduler fingerprint excludes untrusted verification flags", async () => {
  const f = fixture();

  const first = await f.run();

  Object.assign(f.row, {
    workerQuiescenceVerified: true,
    workerIdentityMatches: true,
    providerOperationsSettled: true,
    administratorAuthorizationVerified: true,
    transactionalJournalAvailable: true,
    executionDeadlineExpired: true,
  });

  const second = await f.run();

  assertIntegratedOwnershipDigest(first);
  assertIntegratedOwnershipDigest(second);

  assert.equal(first.evidenceDigest, second.evidenceDigest);
  assert.equal(first.decision.action, second.decision.action);
  assert.equal(first.decision.reason, second.decision.reason);
});
