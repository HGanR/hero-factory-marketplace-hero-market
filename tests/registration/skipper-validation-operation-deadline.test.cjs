const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const source = path.resolve(
  __dirname,
  "../../src/lib/db/skipper-validation-operation-deadline.ts"
);

const compiled = ts.transpileModule(
  fs.readFileSync(source, "utf8"),
  {
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      strict: true
    }
  }
);

assert.equal(
  (compiled.diagnostics || []).filter(
    d => d.category === ts.DiagnosticCategory.Error
  ).length,
  0
);

const moduleObject = { exports: {} };

new Function(
  "require",
  "module",
  "exports",
  compiled.outputText
)(
  name => {
    if (name === "server-only") return {};

    throw new Error(`Unexpected dependency: ${name}`);
  },
  moduleObject,
  moduleObject.exports
);

const {
  withValidationOperationDeadline: deadline,
  ValidationOperationDeadlineError,
  VALIDATION_OPERATION_TIMEOUT_MS
} = moduleObject.exports;

const sleep = ms =>
  new Promise(resolve => setTimeout(resolve, ms));

test("default deadline is bounded", () => {
  assert.equal(
    VALIDATION_OPERATION_TIMEOUT_MS,
    15000
  );
});

test("successful operation preserves result", async () => {
  const result = await deadline(
    async () => 42,
    () => assert.fail("Unexpected invalidation."),
    100
  );

  assert.equal(result, 42);
});

test("successful undefined result is preserved", async () => {
  assert.equal(
    await deadline(
      async () => {},
      () => assert.fail("Unexpected invalidation."),
      100
    ),
    undefined
  );
});

test("original application failure is preserved", async () => {
  const original = new Error("Application failure.");

  await assert.rejects(
    deadline(
      async () => { throw original; },
      () => assert.fail("Unexpected invalidation."),
      100
    ),
    error => error === original
  );
});

test("synchronous failure is preserved", async () => {
  const original = new Error("Synchronous failure.");

  await assert.rejects(
    deadline(
      () => { throw original; },
      () => assert.fail("Unexpected invalidation."),
      100
    ),
    error => error === original
  );
});

test("stalled operation invalidates exactly once", async () => {
  let invalidations = 0;

  await assert.rejects(
    deadline(
      () => new Promise(() => {}),
      () => { invalidations++; },
      10
    ),
    ValidationOperationDeadlineError
  );

  assert.equal(invalidations, 1);
});

test("timed-out operation is never retried", async () => {
  let attempts = 0;

  await assert.rejects(
    deadline(
      () => {
        attempts++;
        return new Promise(() => {});
      },
      () => {},
      10
    ),
    ValidationOperationDeadlineError
  );

  assert.equal(attempts, 1);
});

test("cleanup failure preserves deadline error", async () => {
  await assert.rejects(
    deadline(
      () => new Promise(() => {}),
      () => {
        throw new Error("Synthetic cleanup failure.");
      },
      10
    ),
    ValidationOperationDeadlineError
  );
});

test("late successful result cannot replace timeout", async () => {
  let finish;

  const running = deadline(
    () => new Promise(resolve => {
      finish = resolve;
    }),
    () => {},
    10
  );

  await assert.rejects(
    running,
    ValidationOperationDeadlineError
  );

  finish(42);

  await sleep(5);
});

test("late rejection is safely consumed", async () => {
  let fail;

  const running = deadline(
    () => new Promise((_, reject) => {
      fail = reject;
    }),
    () => {},
    10
  );

  await assert.rejects(
    running,
    ValidationOperationDeadlineError
  );

  fail(new Error("Late synthetic failure."));

  await sleep(5);
});

test("successful completion clears deadline timer", async () => {
  let invalidations = 0;

  await deadline(
    async () => 42,
    () => { invalidations++; },
    20
  );

  await sleep(40);

  assert.equal(invalidations, 0);
});

test("failed completion clears deadline timer", async () => {
  let invalidations = 0;

  await assert.rejects(
    deadline(
      async () => { throw new Error("Failure."); },
      () => { invalidations++; },
      20
    ),
    /Failure/
  );

  await sleep(40);

  assert.equal(invalidations, 0);
});

for (const invalid of [
  0,
  -1,
  1.5,
  NaN,
  Infinity,
  15001
]) {
  test(`rejects invalid deadline: ${invalid}`, async () => {
    await assert.rejects(
      deadline(
        async () => {
          assert.fail("Operation must not execute.");
        },
        () => {},
        invalid
      ),
      /deadline rejected/
    );
  });
}
