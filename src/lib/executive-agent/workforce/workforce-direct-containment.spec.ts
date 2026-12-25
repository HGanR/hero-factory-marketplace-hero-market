import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const executor = readFileSync(
  "src/lib/agent-plugins/execute-agent-action.ts",
  "utf8"
);

const propertyChat = readFileSync(
  "src/app/api/green-terrain/property-chat/route.ts",
  "utf8"
);

const executorStart = executor.indexOf(
  "export async function executeAgentAction("
);

const propertyStart = propertyChat.indexOf(
  "export async function POST("
);

assert.ok(executorStart >= 0);
assert.ok(propertyStart >= 0);

const action = executor.slice(executorStart);
const property = propertyChat.slice(propertyStart);

const guard =
  "assertWorkforceExecutionNotContained(agentId);";

function precedes(
  source: string,
  first: string,
  second: string
) {
  const a = source.indexOf(first);
  const b = source.indexOf(second);

  assert.ok(a >= 0, `Missing: ${first}`);
  assert.ok(b >= 0, `Missing: ${second}`);
  assert.ok(a < b, `${first} must precede ${second}`);
}

for (const [name, boundary] of [
  ["agent access lookup", "await canAccessAgent("],
  ["action definition lookup", "getActionDefinition("],
  ["capability retrieval", "await resolveAgentCapabilities("],
  ["Google credential retrieval", "await getValidGoogleAccessTokenForAgent("],
  ["action handler selection", "ACTION_HANDLERS["],
  ["conversation retrieval", "await resolveMergedConversationForExecute("],
  ["provider action execution", "await handler("],
]) {
  test(`direct guard precedes ${name}`, () => {
    precedes(action, guard, boundary);
  });
}

test("direct containment returns forbidden", () => {
  assert.match(
    action,
    /try\s*\{\s*assertWorkforceExecutionNotContained\(agentId\);\s*\}\s*catch\s*\{\s*return\s*\{\s*ok:\s*false,\s*error:\s*"Forbidden",\s*code:\s*"FORBIDDEN",?\s*\};/
  );
});

test("existing direct access check remains mandatory", () => {
  precedes(
    action,
    "await canAccessAgent(",
    "await getValidGoogleAccessTokenForAgent("
  );
});

test("existing write confirmation remains mandatory", () => {
  precedes(
    action,
    'if (raw.confirmed !== true)',
    "await handler("
  );
});

test("property guard follows published assignment resolution", () => {
  precedes(
    property,
    "const agentId = rows[0]?.agentId;",
    guard
  );
});

test("property guard precedes NPC retrieval", () => {
  precedes(property, guard, ".from(oasisNpcs)");
});

test("property guard precedes session retrieval", () => {
  precedes(property, guard, ".from(oasisNpcSessions)");
});

test("property guard precedes forwarded request", () => {
  precedes(property, guard, "new NextRequest(");
});

test("property guard precedes NPC execution", () => {
  precedes(property, guard, "return npcChatPost(");
});

test("property containment returns generic unavailable response", () => {
  assert.match(
    property,
    /try\s*\{\s*assertWorkforceExecutionNotContained\(agentId\);\s*\}\s*catch\s*\{\s*return NextResponse\.json\(\s*\{ error: "Property agent unavailable" \},\s*\{ status: 404 \}\s*\);/
  );
});

test("published assignment restriction preserved", () => {
  precedes(
    property,
    "AND source = 'npc' AND status = 'published'",
    guard
  );
});

test("existing NPC session identity check preserved", () => {
  precedes(
    property,
    "session.npcNpcId !== agentId",
    "return npcChatPost("
  );
});
