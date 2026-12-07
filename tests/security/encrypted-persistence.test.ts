import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { readEncryptedState, writeEncryptedState } = createRequire(import.meta.url)("../../src/components/financial-readiness/encryptedPersistence.ts") as typeof import("../../src/components/financial-readiness/encryptedPersistence");
import type { FinancialReadinessState } from "../../src/components/financial-readiness/state";

test("encrypted persistence isolates owners and rejects cancelled writes", async () => {
  const originalFetch = globalThis.fetch;
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const records = new Map<string, string>();
  let owner = "101";
  let authorized = true;
  globalThis.fetch = async () => new Response(JSON.stringify({ owner }), { status: authorized ? 200 : 401 });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => records.get(key) ?? null,
    setItem: (key: string, value: string) => records.set(key, value),
  } });
  const passphrase = "synthetic-only-vault-passphrase";
  const state = { synthetic: "private test record" } as unknown as FinancialReadinessState;
  const controller = new AbortController();
  try {
    await writeEncryptedState("101", passphrase, state, controller.signal);
    assert.equal(records.size, 1);
    assert.equal([...records.values()][0].includes("private test record"), false);
    assert.deepEqual(await readEncryptedState("101", passphrase), state);
    await assert.rejects(readEncryptedState("101", "wrong-passphrase-test"));
    owner = "202";
    await assert.rejects(readEncryptedState("101", passphrase));
    assert.equal(await readEncryptedState("202", passphrase), null);
    await assert.rejects(writeEncryptedState("101", passphrase, state, controller.signal));
    owner = "101";
    controller.abort();
    await assert.rejects(writeEncryptedState("101", passphrase, state, controller.signal));
    authorized = false;
    await assert.rejects(readEncryptedState("101", passphrase));
    assert.equal(records.size, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
