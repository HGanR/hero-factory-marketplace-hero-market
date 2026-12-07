import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeEphemeralFinancialCsv } from "../../src/lib/accounting/ephemeral-financial-analysis";
const mapping = {date:0,description:1,amount:2,header:true,positiveMeans:"inflow" as const};
function bytes(s:string):ArrayBuffer { return new TextEncoder().encode(s).buffer as ArrayBuffer; }
test("ephemeral analysis excludes free text and unmapped identifiers",()=>{
  const input=bytes("date,description,amount,account\n2026-01-01,PRIVATE_CANARY_NAME,12.34,PRIVATE_CANARY_ACCOUNT\n");
  const result=analyzeEphemeralFinancialCsv(input,mapping);
  assert.deepEqual(result.transactions,[{row:2,date:"2026-01-01",cents:1234,possibleDuplicate:false}]);
  assert.equal(JSON.stringify(result).includes("PRIVATE_CANARY"),false);
  assert.equal(result.receipt.acceptedCount,1);
  assert.ok(new Uint8Array(input).every(v=>v===0));
});
test("malformed input is cleared even on failure",()=>{
  const input=bytes('date,description,amount\n2026-01-01,"PRIVATE_CANARY');
  assert.throws(()=>analyzeEphemeralFinancialCsv(input,mapping));
  assert.ok(new Uint8Array(input).every(v=>v===0));
});
