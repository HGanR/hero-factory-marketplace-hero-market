import { test } from "node:test";
import assert from "node:assert/strict";
import { sealDocument, openDocument } from "../../src/lib/accounting/private-document-crypto";

test("binary document encryption authenticates owner, document and contents", async () => {
  const bytes = new TextEncoder().encode("synthetic statement only").buffer;
  const pass = "synthetic-document-passphrase";
  const envelope = await sealDocument(bytes, pass, "101", "doc-a");
  const second = await sealDocument(bytes, pass, "101", "doc-a");
  assert.notDeepEqual(envelope.ciphertext, second.ciphertext);
  assert.deepEqual(await openDocument(envelope, pass, "101", "doc-a"), bytes);
  await assert.rejects(openDocument(envelope, pass, "202", "doc-a"));
  await assert.rejects(openDocument(envelope, pass, "101", "doc-b"));
  await assert.rejects(openDocument(envelope, "incorrect-passphrase", "101", "doc-a"));
  const altered = envelope.ciphertext.slice(0);
  new Uint8Array(altered)[0] ^= 1;
  await assert.rejects(openDocument({...envelope, ciphertext: altered}, pass, "101", "doc-a"));
  await assert.rejects(sealDocument(new ArrayBuffer(0), pass, "101", "doc-a"));
  await assert.rejects(sealDocument(new ArrayBuffer(25 * 1024 * 1024 + 1), pass, "101", "doc-a"));
  await assert.rejects(sealDocument(bytes, "short", "101", "doc-a"));
});
