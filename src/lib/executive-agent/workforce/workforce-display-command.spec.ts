import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveWorkforceDisplayCommand, workforceDisplayAcknowledgement, splitWorkforceRails } from "./workforce-display-command";

test("conversational and speech-transcription workforce requests open the view", () => {
  for (const phrase of [
    "Skipper, pull up my current workforce.", "Pull of current workforce",
    "Hey Skipper, could you please show me the entire AI employee list?",
    "Bring up all agents", "Skipper go ahead and show me all of my AI employees", "Let me see the complete workforce", "Open agent network", "Show our workforce on screen please",
    "Turn the workforce on", "Show me my current workforce roster",
  ]) assert.equal(resolveWorkforceDisplayCommand(phrase), "show", phrase);
});

test("natural hide commands close the view without changing employee status", () => {
  for (const phrase of [
    "Skipper, hide my workforce", "Close the AI employee list", "Please retract the workforce network",
    "Turn off the workforce", "Toggle current workforce off", "Put away the workforce for me",
  ]) assert.equal(resolveWorkforceDisplayCommand(phrase), "hide", phrase);
  assert.match(workforceDisplayAcknowledgement("hide"), /No employee or task status has changed/);
});

test("operational, ambiguous, and compound requests are not intercepted", () => {
  for (const phrase of [
    "Show the workforce and email pending customers", "Show me Bentley",
    "List active campaigns", "Pause the workforce", "Activate all agents",
    "How many agents are working?", "Assign the workforce to a building",
    "Do not show the workforce", "Show me all agents who are currently working",
    "Hide the workforce then deploy a new agent", "What is my workforce?",
    "", null, 22,
  ]) assert.equal(resolveWorkforceDisplayCommand(phrase), null, String(phrase));
});

test("every registry entry remains present in two balanced rails with no eight-card cap", () => {
  for (const count of [0, 1, 2, 7, 8, 9, 13, 500]) {
    const entries = Array.from({ length: count }, (_, i) => "agent-" + i);
    const [left, right] = splitWorkforceRails(entries);
    assert.deepEqual([...left, ...right], entries);
    assert.ok(Math.abs(left.length - right.length) <= 1);
  }
});
