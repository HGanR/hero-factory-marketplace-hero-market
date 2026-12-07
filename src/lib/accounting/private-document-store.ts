import { sealDocument, openDocument, type PrivateDocumentEnvelope } from "./private-document-crypto";

import { sealFinancialRecord, openFinancialRecord, type VaultEnvelope } from "./private-vault-crypto";
export type DocumentMetadata = { name: string; mimeType: string };
type StoredDocument = { owner: string; id: string; envelope: PrivateDocumentEnvelope; metadata?: VaultEnvelope };
async function verifyOwner(owner: string) {
  const response = await fetch("/api/financial-readiness/vault-session", { credentials: "same-origin", cache: "no-store" });
  if (!response.ok || (await response.json()).owner !== owner) throw new Error("Vault session unavailable");
}
function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("private-accounting-documents-v1", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("documents", { keyPath: ["owner", "id"] });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("Document storage unavailable"));
  });
}
async function operation<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction("documents", mode);
      const request = run(tx.objectStore("documents"));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = tx.onerror = () => reject(new Error("Document storage operation failed"));
    });
  } finally { db.close(); }
}
export async function savePrivateDocument(owner: string, passphrase: string, bytes: ArrayBuffer, signal: AbortSignal, metadata?: DocumentMetadata): Promise<string> {
  signal.throwIfAborted();
  await verifyOwner(owner);
  const id = crypto.randomUUID();
  const envelope = await sealDocument(bytes, passphrase, owner, id);
  const sealedMetadata = metadata ? await sealFinancialRecord({ name: metadata.name.slice(0, 255), mimeType: metadata.mimeType.slice(0, 128) }, passphrase, owner, "document-metadata:" + id) : undefined;
  await verifyOwner(owner);
  signal.throwIfAborted();
  await operation("readwrite", store => store.add({ owner, id, envelope, metadata: sealedMetadata } satisfies StoredDocument));
  return id;
}
export async function readPrivateDocument(owner: string, id: string, passphrase: string, signal: AbortSignal): Promise<ArrayBuffer> {
  signal.throwIfAborted();
  await verifyOwner(owner);
  const record = await operation("readonly", store => store.get([owner, id])) as StoredDocument | undefined;
  if (!record || record.owner !== owner || record.id !== id) throw new Error("Document unavailable");
  const bytes = await openDocument(record.envelope, passphrase, owner, id);
  try {
    await verifyOwner(owner);
    signal.throwIfAborted();
    return bytes;
  } catch (error) { new Uint8Array(bytes).fill(0); throw error; }
}

export async function listPrivateDocuments(owner: string, passphrase: string, signal: AbortSignal): Promise<Array<{id: string; metadata: DocumentMetadata | null}>> {
  signal.throwIfAborted();
  await verifyOwner(owner);
  const keys = await operation("readonly", store => store.getAllKeys(IDBKeyRange.bound([owner], [owner, []], false, true)));
  const result: Array<{id: string; metadata: DocumentMetadata | null}> = [];
  for (const key of keys) {
    signal.throwIfAborted();
    if (!Array.isArray(key) || key[0] !== owner || typeof key[1] !== "string") continue;
    const record = await operation("readonly", store => store.get(key)) as StoredDocument | undefined;
    if (!record || record.owner !== owner || record.id !== key[1]) continue;
    const metadata = record.metadata ? await openFinancialRecord(record.metadata, passphrase, owner, "document-metadata:" + record.id) as DocumentMetadata : null;
    result.push({ id: record.id, metadata });
  }
  await verifyOwner(owner);
  signal.throwIfAborted();
  return result;
}

/** Caller must obtain explicit member confirmation before invoking deletion. */
export async function deletePrivateDocument(owner: string, id: string, passphrase: string, signal: AbortSignal): Promise<void> {
  const bytes = await readPrivateDocument(owner, id, passphrase, signal);
  new Uint8Array(bytes).fill(0);
  await verifyOwner(owner);
  signal.throwIfAborted();
  const db = await database();
  try {
    signal.throwIfAborted();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("documents", "readwrite");
      const abort = () => { try { tx.abort(); } catch { /* transaction already finished */ } };
      const cleanup = () => signal.removeEventListener("abort", abort);
      tx.oncomplete = () => { cleanup(); resolve(); };
      tx.onabort = tx.onerror = () => { cleanup(); reject(new Error("Document deletion failed")); };
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) { abort(); return; }
      tx.objectStore("documents").delete([owner, id]);
    });
  } finally { db.close(); }
}

/** Structured-clone backup; caller handles portable file serialization. */
export async function exportPrivateDocument(owner: string, id: string, passphrase: string, signal: AbortSignal): Promise<StoredDocument> {
  signal.throwIfAborted();
  await verifyOwner(owner);
  const record = await operation("readonly", store => store.get([owner, id])) as StoredDocument | undefined;
  if (!record || record.owner !== owner || record.id !== id) throw new Error("Document unavailable");
  await validateBackup(record, owner, passphrase);
  await verifyOwner(owner);
  signal.throwIfAborted();
  return record;
}
async function validateBackup(record: StoredDocument, owner: string, passphrase: string) {
  if (record.owner !== owner || !/^[0-9a-f-]{36}$/i.test(record.id)) throw new Error("Invalid backup identity");
  const bytes = await openDocument(record.envelope, passphrase, owner, record.id);
  new Uint8Array(bytes).fill(0);
  if (record.metadata) {
    const metadata = await openFinancialRecord(record.metadata, passphrase, owner, "document-metadata:" + record.id) as DocumentMetadata;
    if (!metadata || typeof metadata.name !== "string" || typeof metadata.mimeType !== "string" ||
        metadata.name.length > 255 || metadata.mimeType.length > 128) throw new Error("Invalid backup metadata");
  }
}
export async function restorePrivateDocument(owner: string, backup: StoredDocument, passphrase: string, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  await verifyOwner(owner);
  const record = structuredClone(backup);
  await validateBackup(record, owner, passphrase);
  await verifyOwner(owner);
  signal.throwIfAborted();
  // add, not put: never replace an existing document during recovery.
  await operation("readwrite", store => store.add(record));
  return record.id;
}
