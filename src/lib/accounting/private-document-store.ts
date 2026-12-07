import { sealDocument, openDocument, type PrivateDocumentEnvelope } from "./private-document-crypto";

type StoredDocument = { owner: string; id: string; envelope: PrivateDocumentEnvelope };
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
export async function savePrivateDocument(owner: string, passphrase: string, bytes: ArrayBuffer, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  await verifyOwner(owner);
  const id = crypto.randomUUID();
  const envelope = await sealDocument(bytes, passphrase, owner, id);
  await verifyOwner(owner);
  signal.throwIfAborted();
  await operation("readwrite", store => store.add({ owner, id, envelope } satisfies StoredDocument));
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
