import assert from "node:assert/strict";
import test from "node:test";
import { EXECUTIVE_DOCK_PROMPTS, EXECUTIVE_PRIMARY_MODULES, EXECUTIVE_SECONDARY_MODULES, resolveSkipperVoicePresence } from "./executive-command-layout";
import { EXECUTIVE_COMMAND_PROMPTS, resolveExecutiveCommandPromptFromVoice } from "./executive-command-prompts";
import { EXECUTIVE_SUBJECTS } from "./executive-subject-nav";

test("each existing desk opens one unique registered command", () => {
  assert.deepEqual(Object.keys(EXECUTIVE_DOCK_PROMPTS).sort(), EXECUTIVE_SUBJECTS.map(s => s.id).sort());
  assert.equal(new Set(Object.values(EXECUTIVE_DOCK_PROMPTS)).size, EXECUTIVE_SUBJECTS.length);
});
test("command drawer keeps oversight modules and removes exact dock duplicates without losing commands", () => {
  const all = [...Object.values(EXECUTIVE_DOCK_PROMPTS), ...EXECUTIVE_PRIMARY_MODULES, ...EXECUTIVE_SECONDARY_MODULES];
  assert.equal(new Set(all).size, all.length);
  assert.deepEqual(all.sort(), EXECUTIVE_COMMAND_PROMPTS.map(p => p.id).sort());
  assert.ok(EXECUTIVE_PRIMARY_MODULES.includes("agent_network"));
  assert.ok(EXECUTIVE_PRIMARY_MODULES.includes("pending_approvals"));
});
test("voice still resolves oversight and desk commands", () => {
  assert.equal(resolveExecutiveCommandPromptFromVoice("Skipper, open troo town"), "troo_town_desk");
  assert.equal(resolveExecutiveCommandPromptFromVoice("Skipper, show agent network"), "agent_network");
});
test("hologram is idle while open microphone is silent", () => {
  const silent = {listening:true,userSpeaking:false,dictating:false,voiceProcessing:false,outputSpeaking:false};
  assert.equal(resolveSkipperVoicePresence(silent), "idle");
  assert.equal(resolveSkipperVoicePresence({...silent,userSpeaking:true}), "listening");
  assert.equal(resolveSkipperVoicePresence({...silent,dictating:true}), "listening");
  assert.equal(resolveSkipperVoicePresence({...silent,voiceProcessing:true}), "processing");
  assert.equal(resolveSkipperVoicePresence({...silent,voiceProcessing:true,outputSpeaking:true}), "speaking");
  assert.equal(resolveSkipperVoicePresence({...silent,listening:false}), "idle");
});
