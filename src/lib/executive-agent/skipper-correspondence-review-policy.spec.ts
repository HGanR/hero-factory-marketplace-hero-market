import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyCorrespondenceReview as classify, SKIPPER_RESPONSE_WINDOW_MS as windowMs } from "./skipper-correspondence-review-policy";

const base = {pendingAccount: true, confirmedSentAtMs: 1000, replyState: "none" as const, deliveryUncertain: false, nowMs: 1000 + windowMs};
test("review begins at exactly 72 hours", () => {
  assert.equal(classify({...base, nowMs: base.nowMs - 1}), "awaiting_response");
  assert.equal(classify(base), "manual_review");
});
test("no confirmed send means no review countdown", () => {
  assert.equal(classify({...base, confirmedSentAtMs: null}), "awaiting_contact");
});
test("reply and account status override elapsed time", () => {
  assert.equal(classify({...base, replyState: "received"}), "response_received");
  assert.equal(classify({...base, pendingAccount: false}), "not_pending");
});
test("uncertain evidence cannot trigger review", () => {
  assert.equal(classify({...base, deliveryUncertain: true}), "reconcile");
  assert.equal(classify({...base, replyState: "unknown"}), "reconcile");
  assert.equal(classify({...base, confirmedSentAtMs: NaN}), "reconcile");
  assert.equal(classify({...base, confirmedSentAtMs: base.nowMs + 1}), "reconcile");
});
