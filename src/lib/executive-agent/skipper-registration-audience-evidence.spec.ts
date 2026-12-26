import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeRegistrationBase, decodeRegistrationPreflight } from "./skipper-registration-audience-evidence";

const date = "2026-12-25T00:00:00.000Z";
const base = decodeRegistrationBase([{ total: "30", today: "0", pending: "20" }], date);
test("all-time pending count is independent of today's zero signups",()=>{
  assert.deepEqual(base,{total:30,today:0,pending:20,approved:10,generatedAt:date});
});
test("zero registrants is valid only when explicitly returned",()=>{
  assert.equal(decodeRegistrationBase([{total:0,today:0,pending:0}],date).pending,0);
});
test("invalid count evidence fails rather than becoming zero",()=>{
  for (const rows of [[],[{total:null,today:0,pending:0}],[{total:1,today:2,pending:0}],[{total:1,today:0,pending:2}],[{total:1,today:0,pending:-1}]]) {
    assert.throws(()=>decodeRegistrationBase(rows,date));
  }
});
test("verified eligible and already contacted are distinct from the pending audience",()=>{
  const counts=decodeRegistrationPreflight(base,[{pending:20,verifiedEligible:8,queuedEligible:6}],[{matchedResponses:2}],[{contacted:4}]);
  assert.deepEqual(counts,{...base,verifiedEligible:8,queuedEligible:6,matchedResponses:2,contacted:4});
});
test("missing or inconsistent optional evidence never hides the account registry counts",()=>{
  for (const cohort of [null,[{pending:21,verifiedEligible:8,queuedEligible:6}],[{pending:20,verifiedEligible:8,queuedEligible:9}],[{pending:20,verifiedEligible:21,queuedEligible:6}]]) {
    assert.deepEqual(decodeRegistrationPreflight(base,cohort,[{matchedResponses:2}],[{contacted:4}]),{...base,verifiedEligible:null,queuedEligible:null,matchedResponses:null,contacted:null});
  }
});
