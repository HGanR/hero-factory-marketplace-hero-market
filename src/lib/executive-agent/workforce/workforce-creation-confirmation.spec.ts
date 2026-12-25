import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

import {
  validateWorkforceCreationConfirmation,
} from "./workforce-creation-confirmation";

import {
  readWorkforceConfirmationBody,
  MAX_CONFIRMATION_BYTES,
} from "./workforce-confirmation-body";

const design = {
  name: "TROO AI Studios Receptionist",
  role: "Receptionist",
  purpose: "Provide approved visitor information.",
  duties: ["Explain approved AI Agency services."],
  runtimeType: "receptionist",
};

const approval = {
  id: "00000000-0000-4000-8000-000000000001",
  adminUserId: 1,
  proposedAction: "createWorkforceAgent",
  targetType: "workforce_creation",
  targetId: null,
  status: "pending",
  payloadJson: JSON.stringify({ design }),
};

const confirmation = {
  approvalId: approval.id,
  proposedAction: approval.proposedAction,
  targetType: approval.targetType,
  targetId: null,
  payloadJson: approval.payloadJson,
  confirmed: true,
};

test("exact reviewed design accepted", () => {
  const result =
    validateWorkforceCreationConfirmation(
      1,
      approval,
      confirmation
    );

  assert.ok(result.ok);
  assert.deepEqual(result.payload, { design });
  assert.equal(result.approvalId, approval.id);
});

for (const input of [
  null,
  undefined,
  {},
  [],
  { ...confirmation, confirmed: false },
  { ...confirmation, confirmed: "true" },
  { ...confirmation, confirmed: undefined },
  { ...confirmation, adminUserId: 1 },
  { ...confirmation, approvalId: "invalid" },
  {
    ...confirmation,
    approvalId: "00000000-0000-4000-8000-000000000002",
  },
  { ...confirmation, targetType: "platform" },
  { ...confirmation, targetId: "another-agent" },
  { ...confirmation, proposedAction: "createSpecializedAgent" },
  { ...confirmation, payloadJson: "" },
  {
    ...confirmation,
    payloadJson: approval.payloadJson + " ",
  },
  {
    ...confirmation,
    payloadJson: JSON.stringify({
      design: {
        ...design,
        duties: ["Different duties."],
      },
    }),
  },
]) {
  test(`invalid confirmation rejected: ${JSON.stringify(input)?.slice(0, 80)}`, () => {
    assert.equal(
      validateWorkforceCreationConfirmation(
        1,
        approval,
        input
      ).ok,
      false
    );
  });
}

test("different authenticated owner rejected", () => {
  assert.equal(
    validateWorkforceCreationConfirmation(
      2,
      approval,
      confirmation
    ).ok,
    false
  );
});

for (const status of [
  "approved",
  "executed",
  "rejected",
  "failed",
]) {
  test(`nonpending approval rejected: ${status}`, () => {
    assert.equal(
      validateWorkforceCreationConfirmation(
        1,
        { ...approval, status },
        confirmation
      ).ok,
      false
    );
  });
}

test("changed persisted design invalidates confirmation", () => {
  const result =
    validateWorkforceCreationConfirmation(
      1,
      {
        ...approval,
        payloadJson: JSON.stringify({
          design: {
            ...design,
            name: "Different Agent",
          },
        }),
      },
      confirmation
    );

  assert.deepEqual(result, {
    ok: false,
    reason: "APPROVAL_CHANGED",
  });
});

function request(
  body: string,
  headers: Record<string, string> = {
    "content-type": "application/json",
  }
) {
  return new Request("http://localhost/approve", {
    method: "POST",
    headers,
    body,
  });
}

test("bounded JSON body accepted", async () => {
  assert.deepEqual(
    await readWorkforceConfirmationBody(
      request(JSON.stringify(confirmation))
    ),
    confirmation
  );
});

test("malformed JSON rejected", async () => {
  assert.equal(
    await readWorkforceConfirmationBody(
      request("{")
    ),
    null
  );
});

test("wrong content type rejected", async () => {
  assert.equal(
    await readWorkforceConfirmationBody(
      request("{}", {
        "content-type": "text/plain",
      })
    ),
    null
  );
});

test("oversized declared body rejected", async () => {
  assert.equal(
    await readWorkforceConfirmationBody(
      request("{}", {
        "content-type": "application/json",
        "content-length": String(
          MAX_CONFIRMATION_BYTES + 1
        ),
      })
    ),
    null
  );
});

test("oversized actual body rejected", async () => {
  assert.equal(
    await readWorkforceConfirmationBody(
      request("x".repeat(MAX_CONFIRMATION_BYTES + 1))
    ),
    null
  );
});

test("absent body rejected", async () => {
  assert.equal(
    await readWorkforceConfirmationBody(
      new Request("http://localhost/approve", {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
      })
    ),
    null
  );
});

const route = readFileSync(
  "src/app/api/admin/executive-agent/approvals/[id]/approve/route.ts",
  "utf8"
);

test("confirmation precedes persistent authority claim", () => {
  const guard = route.indexOf(
    'if (row.proposedAction === "createWorkforceAgent")'
  );

  const validation = route.indexOf(
    "validateWorkforceCreationConfirmation(",
    guard
  );

  const claim = route.indexOf(
    "const authority = await claimPersistedExecutionAuthority("
  );

  assert.ok(guard >= 0);
  assert.ok(validation > guard);
  assert.ok(claim > validation);
});

test("valid workforce confirmation cannot claim authority yet", () => {
  const guard = route.indexOf(
    'if (row.proposedAction === "createWorkforceAgent")'
  );

  const claim = route.indexOf(
    "const authority = await claimPersistedExecutionAuthority("
  );

  const boundary = route.slice(guard, claim);

  assert.ok(
    boundary.includes(
      'error: "WORKFORCE_EXECUTION_DISABLED"'
    )
  );

  assert.ok(
    boundary.includes("return NextResponse.json(")
  );
});

test("legacy approval dispatch remains present", () => {
  assert.ok(route.includes(
    "const exec = await executeExecutiveAuthorizedAction("
  ));

  assert.ok(route.includes(
    "await setExecutiveApprovalStatus("
  ));
});
