import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = readFileSync(
  "src/lib/npc/run-npc-chat.ts",
  "utf8"
);

const start = source.indexOf(
  "export async function runNpcChat("
);

assert.ok(start >= 0);

const runner = source.slice(start);

function precedes(first: string, second: string) {
  const a = runner.indexOf(first);
  const b = runner.indexOf(second);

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

const checks: [string, string, string][] = [
  ["requested identity precedes profile retrieval",
    requested, "await getNpcByNpcId("],

  ["requested identity precedes database NPC retrieval",
    requested, "await getNpcRowByNpcId("],

  ["inactive NPC restriction precedes knowledge",
    "!npcRow.isActive", "await getKnowledgeForNpc("],

  ["canonical identity precedes knowledge",
    canonical, "await getKnowledgeForNpc("],

  ["profile identity precedes knowledge",
    profile, "await getKnowledgeForNpc("],

  ["canonical identity precedes deterministic response",
    canonical, "buildNpcResponse("],

  ["profile identity precedes deterministic response",
    profile, "buildNpcResponse("],

  ["canonical identity precedes LLM execution",
    canonical, "await generateLlmResponse("],

  ["profile identity precedes LLM execution",
    profile, "await generateLlmResponse("],

  ["canonical guard outside fallback handling",
    canonical, "try {"],

  ["profile guard outside fallback handling",
    profile, "try {"],

  ["profile association checked before knowledge",
    "profile.id !== npcRow.npcId",
    "await getKnowledgeForNpc("],

  ["profile association checked before response",
    "profile.id !== npcRow.npcId",
    "buildNpcResponse("],
];

for (const [name, first, second] of checks) {
  test(name, () => precedes(first, second));
}
