import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  parseWorkforceCreationCommand,
  isWorkforceCreationCommand,
} from "./workforce-creation-command";

import {
  detectWriteIntent,
} from "../executive-agent-write-intent";

import {
  dedupeProposedWrites,
} from "../executive-agent-intent-plan-pure";

const design = {
  name: "TROO AI Studios Receptionist",
  role: "Receptionist",
  purpose: "Provide approved studio information.",
  duties: ["Explain approved AI Agency services."],
  runtimeType: "receptionist",
};

const command =
  "Create workforce agent: " +
  JSON.stringify(design);

test("structured command is recognized", () => {
  assert.equal(
    isWorkforceCreationCommand(command),
    true
  );
});

test("structured design is preserved exactly", () => {
  const result = parseWorkforceCreationCommand(
    command,
    "write_request"
  );

  assert.ok(result.recognized && result.ok);
  assert.deepEqual(result.payload, { design });
  assert.equal(result.targetType, "workforce_creation");
  assert.equal(result.targetId, null);
  assert.equal(result.operationalAuthority, false);
});

test("case-insensitive command recognition", () => {
  const result = parseWorkforceCreationCommand(
    command.replace(
      "Create workforce agent:",
      "CREATE WORKFORCE AGENT:"
    ),
    "write_request"
  );

  assert.ok(result.recognized && result.ok);
});

for (const mode of ["read", "plan", null, undefined]) {
  test(`command blocked in ${String(mode)} mode`, () => {
    const result =
      parseWorkforceCreationCommand(command, mode);

    assert.ok(result.recognized);
    assert.equal(result.ok, false);
  });
}

for (const payload of [
  "",
  "Receptionist",
  "{",
  "null",
  "[]",
  "{}",
  JSON.stringify({
    ...design,
    runtimeType: "executive_admin",
  }),
  JSON.stringify({
    ...design,
    status: "active",
  }),
  JSON.stringify({
    ...design,
    permissions: ["write:agents"],
  }),
]) {
  test(`invalid design rejected: ${payload}`, () => {
    const result = parseWorkforceCreationCommand(
      "Create workforce agent: " + payload,
      "write_request"
    );

    assert.ok(result.recognized);
    assert.equal(result.ok, false);
  });
}

test("unrelated commands remain unrecognized", () => {
  assert.deepEqual(
    parseWorkforceCreationCommand(
      "List my workforce agents",
      "read"
    ),
    { recognized: false }
  );
});

test("explicit command cannot trigger specialized fallback", () => {
  assert.equal(detectWriteIntent(command), null);
});

test("malformed command cannot trigger specialized fallback", () => {
  assert.equal(
    detectWriteIntent(
      "Create workforce agent: Receptionist"
    ),
    null
  );
});

test("legacy specialized creation remains available", () => {
  assert.equal(
    detectWriteIntent(
      "Create a specialized agent"
    )?.action,
    "createSpecializedAgent"
  );
});

test("distinct nested designs remain distinct", () => {
  const actions = [
    {
      action: "createWorkforceAgent",
      payload: { design },
    },
    {
      action: "createWorkforceAgent",
      payload: {
        design: {
          ...design,
          name: "Recording Studio Receptionist",
        },
      },
    },
  ];

  assert.equal(
    dedupeProposedWrites(actions).length,
    2
  );
});

test("identical nested designs deduplicate", () => {
  const action = {
    action: "createWorkforceAgent",
    payload: { design },
  };

  assert.equal(
    dedupeProposedWrites([action, action]).length,
    1
  );
});

test("nested key ordering does not affect deduplication", () => {
  const reversed = Object.fromEntries(
    Object.entries(design).reverse()
  );

  assert.equal(
    dedupeProposedWrites([
      {
        action: "createWorkforceAgent",
        payload: { design },
      },
      {
        action: "createWorkforceAgent",
        payload: { design: reversed },
      },
    ]).length,
    1
  );
});

const orchestrator = readFileSync(
  "src/lib/executive-agent/executive-agent-orchestrator.ts",
  "utf8"
);

test("model-generated workforce proposals removed", () => {
  assert.ok(
    orchestrator.includes(
      "proposedWrites.splice(i, 1)"
    )
  );
});

test("structured command replaces other proposed writes", () => {
  assert.ok(
    orchestrator.includes(
      "if (workforceCommand.recognized) {"
    )
  );

  assert.ok(
    orchestrator.includes(
      "proposedWrites.length = 0;"
    )
  );
});

test("validated payload is queued", () => {
  assert.ok(
    orchestrator.includes(
      "payload: workforceCommand.payload"
    )
  );
});

test("workforce target remains separate", () => {
  assert.ok(
    orchestrator.includes(
      "? WORKFORCE_CREATION_TARGET"
    )
  );
});

test("approval insertion remains behind dry-run guard", () => {
  assert.ok(
    orchestrator.includes(
      "if (!input.dryRun) {\n      await insertExecutiveApproval"
    )
  );
});

test("workforce payload is not truncated", () => {
  assert.ok(
    orchestrator.includes(
      "? JSON.stringify(payload)"
    )
  );
});
