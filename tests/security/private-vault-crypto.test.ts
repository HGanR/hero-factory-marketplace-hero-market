import { test } from "node:test";
import assert from "node:assert/strict";
// Node 22 executes the explicit TypeScript path; the application type checker uses the extensionless type reference.
import { createRequire } from "node:module";
const { sealFinancialRecord, openFinancialRecord } = createRequire(import.meta.url)("../../src/lib/accounting/private-vault-crypto.ts") as typeof import("../../src/lib/accounting/private-vault-crypto");

const password = "synthetic-test-passphrase-only";
const value = { description: "synthetic confidential record", amount: 42 };

test("vault round trip and randomized encryption", async () => {
  const a = await sealFinancialRecord(value, password, "owner-a", "ledger");
  const b = await sealFinancialRecord(value, password, "owner-a", "ledger");
  assert.notDeepEqual(a.salt, b.salt);
  assert.notDeepEqual(a.iv, b.iv);
  assert.notDeepEqual(a.ciphertext, b.ciphertext);
  assert.deepEqual(await openFinancialRecord(a, password, "owner-a", "ledger"), value);
  assert.equal(JSON.stringify(a).includes(value.description), false);
});

test("wrong passphrase, owner, record and modified ciphertext fail closed", async () => {
  const a = await sealFinancialRecord(value, password, "owner-a", "ledger");
  await assert.rejects(openFinancialRecord(a, "incorrect-test-passphrase", "owner-a", "ledger"));
  await assert.rejects(openFinancialRecord(a, password, "owner-b", "ledger"));
  await assert.rejects(openFinancialRecord(a, password, "owner-a", "credit"));
  const changed = { ...a, ciphertext: [...a.ciphertext] };
  changed.ciphertext[0] ^= 1;
  await assert.rejects(openFinancialRecord(changed, password, "owner-a", "ledger"));
});

test("reject short passphrases and malformed envelopes", async () => {
  await assert.rejects(sealFinancialRecord(value, "short", "owner-a", "ledger"));
  await assert.rejects(openFinancialRecord({ version: 1, salt: [], iv: [], ciphertext: [] }, password, "owner-a", "ledger"));
});
