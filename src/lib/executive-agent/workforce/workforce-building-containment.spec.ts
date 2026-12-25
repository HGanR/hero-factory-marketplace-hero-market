import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = readFileSync(
  "src/app/api/app/building-agent/[apiKey]/route.ts",
  "utf8"
);

const start = source.indexOf("export async function GET(");

assert.ok(start >= 0);

const route = source.slice(start);

const bindingGuard =
  "assertWorkforceExecutionNotContained(binding.agentId);";

const agentGuard =
  "assertWorkforceExecutionNotContained(agent.id);";

function precedes(first: string, second: string) {
  const a = route.indexOf(first);
  const b = route.indexOf(second);

  assert.ok(a >= 0, `Missing: ${first}`);
  assert.ok(b >= 0, `Missing: ${second}`);
  assert.ok(a < b, `${first} must precede ${second}`);
}

test("binding lookup precedes containment", () => {
  precedes(".from(aiAgentBuildingBindings)", bindingGuard);
});

test("missing binding restriction preserved", () => {
  precedes("if (!binding || !binding.agentId)", bindingGuard);
});

test("binding guard precedes agent retrieval", () => {
  precedes(bindingGuard, ".from(aiAgents)");
});

test("existing active status restriction preserved", () => {
  precedes('eq(aiAgents.status, "active")', agentGuard);
});

test("resolved identity is independently checked", () => {
  precedes(".from(aiAgents)", agentGuard);
});

test("resolved guard precedes agent configuration disclosure", () => {
  precedes(agentGuard, "agentId: agent.id,");
});

test("resolved guard precedes system prompt disclosure", () => {
  precedes(agentGuard, "systemPrompt: agent.systemPrompt,");
});

test("resolved guard precedes voice configuration disclosure", () => {
  precedes(agentGuard, "voiceProvider: agent.voiceProvider,");
});

test("resolved guard precedes building assignment disclosure", () => {
  precedes(agentGuard, "buildingId: binding.buildingId,");
});

test("both containment guards return generic inactive responses", () => {
  for (const identity of ["binding.agentId", "agent.id"]) {
    const escaped = identity.replace(/\./g, "\\.");

    assert.match(
      route,
      new RegExp(
        "try\\s*\\{\\s*" +
        "assertWorkforceExecutionNotContained\\(" +
        escaped +
        "\\);\\s*\\}\\s*catch\\s*\\{\\s*" +
        "return NextResponse\\.json\\(\\s*" +
        '\\{ error: "Agent not found or inactive" \\},\\s*' +
        "\\{ status: 404 \\}\\s*\\);"
      )
    );
  }
});
