import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const runtime = readFileSync(
  "src/lib/agents/agent-tool-runtime.ts",
  "utf8"
);

const widget = readFileSync(
  "src/app/api/widget/[widgetKey]/message/route.ts",
  "utf8"
);

const loopStart = runtime.indexOf(
  "export async function tryRunAgentChatWithGoogleTools("
);

const replyStart = runtime.indexOf(
  "export async function runAgentLlmReply("
);

assert.ok(loopStart >= 0);
assert.ok(replyStart > loopStart);

const loop = runtime.slice(loopStart, replyStart);
const reply = runtime.slice(replyStart);

const postStart = widget.indexOf(
  "export async function POST("
);

assert.ok(postStart >= 0);

const post = widget.slice(postStart);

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

const runtimeGuard =
  "assertWorkforceExecutionNotContained(params.agentId);";

const widgetGuard =
  "assertWorkforceExecutionNotContained(row.agentId);";

test("tool guard precedes endpoint selection", () => {
  precedes(loop, runtimeGuard, "if (!hasLlmEndpoint(");
});

test("tool guard precedes capability retrieval", () => {
  precedes(loop, runtimeGuard, "await resolveAgentCapabilities(");
});

test("tool guard precedes model invocation", () => {
  precedes(loop, runtimeGuard, "await invokeOpenAiChatCompletion(");
});

test("tool guard precedes connected action execution", () => {
  precedes(loop, runtimeGuard, "await executeAgentAction(");
});

test("LLM guard precedes conversation history retrieval", () => {
  precedes(reply, runtimeGuard, "await resolveMergedPriorForLlm(");
});

test("LLM guard is outside fallback handling", () => {
  precedes(reply, runtimeGuard, "if (!params.skipAgentTools)");
});

test("LLM guard precedes override provider", () => {
  precedes(reply, runtimeGuard, "await params.overridePlainLlmInvoke(");
});

test("LLM guard precedes ordinary provider", () => {
  precedes(reply, runtimeGuard, "await invokeLlmForAgent(");
});

test("LLM guard precedes conversation persistence", () => {
  precedes(reply, runtimeGuard, "await persistAgentConversationAfterReply(");
});

test("widget preserves existing active status check", () => {
  precedes(post, 'row.status !== "active"', widgetGuard);
});

test("widget guard precedes service lookup", () => {
  precedes(post, widgetGuard, "await getServiceStatusForClientId(");
});

test("widget guard precedes conversation creation", () => {
  precedes(post, widgetGuard, "await getOrResumeWidgetConversation(");
});

test("widget guard precedes message persistence", () => {
  precedes(post, widgetGuard, "await appendWidgetMessage(");
});

test("widget guard precedes deterministic responses", () => {
  precedes(post, widgetGuard, "tryMaaniaDeterministicReply(");
});

test("widget guard precedes SKIPPER context retrieval", () => {
  precedes(post, widgetGuard, "await resolveUnifiedSkipperRuntimeContext(");
});

test("widget guard precedes knowledge retrieval", () => {
  precedes(post, widgetGuard, ".from(aiAgentKnowledgeItems)");
});

test("widget guard precedes LLM execution", () => {
  precedes(post, widgetGuard, "await runAgentLlmReply(");
});

test("widget containment returns generic inactive response", () => {
  assert.match(
    post,
    /try\s*\{\s*assertWorkforceExecutionNotContained\(row\.agentId\);\s*\}\s*catch\s*\{\s*return jsonWidget\(\s*\{ error: "Widget not found or inactive" \},\s*404\s*\);/
  );
});
