import { test } from "node:test";
import assert from "node:assert/strict";
import { readPrivateDocument, listPrivateDocuments, exportPrivateDocument, deletePrivateDocument } from "../../src/lib/accounting/private-document-store";
import { readReviewedSnapshot } from "../../src/lib/accounting/private-reviewed-ledger";

test("member B cannot invoke member A private storage operations", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response(JSON.stringify({owner:"202"}), {status:200}); };
  const signal = new AbortController().signal;
  try {
    for (const operation of [
      () => readPrivateDocument("101","synthetic-id","test-passphrase",signal),
      () => listPrivateDocuments("101","test-passphrase",signal),
      () => exportPrivateDocument("101","synthetic-id","test-passphrase",signal),
      () => deletePrivateDocument("101","synthetic-id","test-passphrase",signal),
      () => readReviewedSnapshot("101","test-passphrase","synthetic-id",signal),
    ]) await assert.rejects(operation, /Vault session unavailable|Session mismatch/);
    assert.equal(calls,5);
  } finally { globalThis.fetch = original; }
});
