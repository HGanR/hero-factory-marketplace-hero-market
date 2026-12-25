import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = readFileSync(
  "src/app/api/troo-world/npc-chat/route.ts",
  "utf8"
);

const postStart = source.indexOf(
  "export async function POST("
);

const getStart = source.indexOf(
  "export async function GET("
);

assert.ok(postStart >= 0);
assert.ok(getStart > postStart);

const post = source.slice(postStart, getStart);
const get = source.slice(getStart);

function precedes(
  text: string,
  first: string,
  second: string
) {
  const a = text.indexOf(first);
  const b = text.indexOf(second);

  assert.ok(a >= 0, `Missing: ${first}`);
  assert.ok(b >= 0, `Missing: ${second}`);
  assert.ok(a < b, `${first} must precede ${second}`);
}

const requested =
  "assertWorkforceExecutionNotContained(npcId);";

const canonical =
  "assertWorkforceExecutionNotContained(npc.npcId);";

test("NPC identity input is validated", () => {
  precedes(post, 'typeof npcId !== "string"', requested);
});

test("message input is validated", () => {
  precedes(post, 'typeof message !== "string"', requested);
});

test("requested identity checked before NPC lookup", () => {
  precedes(post, requested, ".from(oasisNpcs)");
});

test("inactive NPCs cannot execute", () => {
  precedes(post, "!npc || !npc.isActive", canonical);
});

test("canonical identity checked before knowledge retrieval", () => {
  precedes(post, canonical, ".from(oasisNpcKnowledge)");
});

test("canonical identity checked before session creation", () => {
  precedes(post, canonical, "await db.insert(oasisNpcSessions)");
});

test("canonical identity checked before executive context", () => {
  precedes(post, canonical, "await resolveUnifiedSkipperRuntimeContext(");
});

test("canonical identity checked before direct OpenAI call", () => {
  precedes(post, canonical, 'await fetch("https://api.openai.com');
});

test("unknown supplied session is rejected", () => {
  precedes(post, "if (!session)", "const prevMessages");
});

test("numeric NPC session identity checked before history", () => {
  precedes(post, "session.npcId !== npc.id", "const prevMessages");
});

test("string NPC session identity checked before history", () => {
  precedes(post, "session.npcNpcId !== npc.npcId", "const prevMessages");
});

test("session identity checked before activity update", () => {
  precedes(post, "session.npcId !== npc.id", ".update(oasisNpcSessions)");
});

test("session identity rechecked before message persistence", () => {
  const save = post.slice(post.indexOf("// Save messages to database"));

  precedes(save, "session.npcId !== npc.id", "await db.insert(oasisNpcMessages)");
  precedes(save, "session.npcNpcId !== npc.npcId", "await db.insert(oasisNpcMessages)");
});

test("history session identity checked before message retrieval", () => {
  precedes(
    get,
    "assertWorkforceExecutionNotContained(session.npcNpcId);",
    ".from(oasisNpcMessages)"
  );
});

test("history resolves canonical NPC before reading messages", () => {
  precedes(get, ".from(oasisNpcs)", ".from(oasisNpcMessages)");
});

test("history verifies session association", () => {
  precedes(get, "npc.npcId !== session.npcNpcId", ".from(oasisNpcMessages)");
});

test("history canonical identity checked before message retrieval", () => {
  precedes(get, canonical, ".from(oasisNpcMessages)");
});
