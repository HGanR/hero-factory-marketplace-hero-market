import { test } from "node:test";
import assert from "node:assert/strict";
import { sealDocument, openDocument } from "../../src/lib/accounting/private-document-crypto";
import { sealFinancialRecord, openFinancialRecord } from "../../src/lib/accounting/private-vault-crypto";
import { encodeDocumentBackup, decodeDocumentBackup } from "../../src/lib/accounting/private-document-backup";

test("portable backup preserves encrypted contents and metadata", async () => {
  const owner = "101", id = "12345678-1234-4234-8234-123456789abc", pass = "synthetic-backup-passphrase";
  const bytes = new TextEncoder().encode("synthetic financial statement").buffer;
  const metadata = { name: "private-statement.pdf", mimeType: "application/pdf" };
  const record = { owner, id, envelope: await sealDocument(bytes, pass, owner, id),
    metadata: await sealFinancialRecord(metadata, pass, owner, "document-metadata:" + id) };
  const blob = encodeDocumentBackup(record);
  assert.ok(!(await blob.text()).includes(metadata.name));
  assert.ok(!(await blob.text()).includes("synthetic financial statement"));
  const restored = await decodeDocumentBackup(blob);
  assert.deepEqual(await openDocument(restored.envelope, pass, owner, id), bytes);
  assert.deepEqual(await openFinancialRecord(restored.metadata!, pass, owner, "document-metadata:" + id), metadata);
  await assert.rejects(openDocument(restored.envelope, pass, "202", id));
  await assert.rejects(decodeDocumentBackup(new Blob(["invalid"])));
  const damaged = new Uint8Array(await blob.arrayBuffer());
  damaged[damaged.length - 1] ^= 1;
  const altered = await decodeDocumentBackup(new Blob([damaged]));
  await assert.rejects(openDocument(altered.envelope, pass, owner, id));
});
