import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

function section(path: string, marker: string) {
  const source = readFileSync(path, "utf8");
  const start = source.indexOf(marker);
  assert.ok(start >= 0);
  return source.slice(start);
}

const central = section(
  "src/app/api/npc/chat/route.ts",
  "export async function POST("
);

const telegram = section(
  "src/app/api/npc/telegram/[webhookKey]/route.ts",
  "export async function POST("
);

const bridge = section(
  "src/lib/npc/llm-bridge.ts",
  "export async function generateLlmResponse("
);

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

const requested =
  "assertWorkforceExecutionNotContained(npcId);";

const canonical =
  "assertWorkforceExecutionNotContained(npcRow.npcId);";

const profile =
  "assertWorkforceExecutionNotContained(profile.id);";

const checks: [string, string, string, string][] = [
  ["central guard precedes authentication", central,
    requested, "await getAuthedUserId("],

  ["central guard precedes profile retrieval", central,
    requested, "await getNpcByNpcId("],

  ["central inactive NPC check", central,
    "!npcRow.isActive", canonical],

  ["central canonical guard precedes session lookup", central,
    canonical, "await getSessionBySessionId("],

  ["central profile guard precedes session lookup", central,
    profile, "await getSessionBySessionId("],

  ["unknown central session rejected", central,
    "if (sessionId && !session)", "await createSession("],

  ["central user ownership checked", central,
    "session.userId !== userId", "await getMessagesForSession("],

  ["central numeric NPC association checked", central,
    "session.npcId !== npcRow.id", "await getMessagesForSession("],

  ["central string NPC association checked", central,
    "session.npcNpcId !== npcRow.npcId", "await getMessagesForSession("],

  ["central session stores canonical identity", central,
    "npcNpcId: npcRow.npcId,", "await getMessagesForSession("],

  ["Telegram inactive NPC blocked", telegram,
    "!npcRow.isActive", canonical],

  ["Telegram guard precedes request parsing", telegram,
    canonical, "await req.json("],

  ["Telegram guard precedes greeting transmission", telegram,
    canonical, "await sendTelegramMessage("],

  ["Telegram profile checked before session creation", telegram,
    profile, "await createSession("],

  ["Telegram user association checked", telegram,
    "session.userId !== null", "await getKnowledgeForNpc("],

  ["Telegram numeric NPC association checked", telegram,
    "session.npcId !== npcRow.id", "await getKnowledgeForNpc("],

  ["Telegram string NPC association checked", telegram,
    "session.npcNpcId !== npcRow.npcId", "await getKnowledgeForNpc("],

  ["Telegram guard precedes message persistence", telegram,
    canonical, "await addMessage("],

  ["shared LLM guard precedes feature flag", bridge,
    "assertWorkforceExecutionNotContained(params.profile.id);",
    "process.env.NPC_LLM_ENABLED"],

  ["shared LLM guard precedes provider invocation", bridge,
    "assertWorkforceExecutionNotContained(params.profile.id);",
    "await invokeNpcLlm("],
];

for (const [name, source, first, second] of checks) {
  test(name, () => precedes(source, first, second));
}

test("central session ownership rechecked after creation", () => {
  const created = central.slice(
    central.indexOf("await createSession(")
  );

  precedes(
    created,
    "session.userId !== userId",
    "await getMessagesForSession("
  );

  precedes(
    created,
    "session.npcId !== npcRow.id",
    "await getMessagesForSession("
  );
});

test("Telegram contained identity produces no external reply", () => {
  assert.match(
    telegram,
    /try\s*\{\s*assertWorkforceExecutionNotContained\(npcRow\.npcId\);\s*\}\s*catch\s*\{\s*return NextResponse\.json\(\{ ok: true \}\);/
  );
});
