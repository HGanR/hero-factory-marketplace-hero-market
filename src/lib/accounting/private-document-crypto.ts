// Local document encryption; no network or persistent storage operations.
const MAX_BYTES = 25 * 1024 * 1024;
const encoder = new TextEncoder();
export type PrivateDocumentEnvelope = {
  version: 1;
  salt: Uint8Array<ArrayBuffer>;
  iv: Uint8Array<ArrayBuffer>;
  ciphertext: ArrayBuffer;
};
function aad(owner: string, documentId: string) {
  if (!owner || !documentId) throw new Error("Document identity required");
  return encoder.encode(JSON.stringify(["accounting-document", 1, owner, documentId]));
}
async function key(passphrase: string, salt: Uint8Array<ArrayBuffer>) {
  if (passphrase.length < 12) throw new Error("Vault passphrase too short");
  const bytes = encoder.encode(passphrase);
  try {
    const material = await crypto.subtle.importKey("raw", bytes, "PBKDF2", false, ["deriveKey"]);
    return await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 600000 }, material,
      { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  } finally { bytes.fill(0); }
}
export async function sealDocument(bytes: ArrayBuffer, passphrase: string, owner: string, documentId: string): Promise<PrivateDocumentEnvelope> {
  if (!bytes.byteLength || bytes.byteLength > MAX_BYTES) throw new Error("Invalid document size");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const additionalData = aad(owner, documentId);
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData, tagLength: 128 },
    await key(passphrase, salt), bytes);
  return { version: 1, salt, iv, ciphertext };
}
export async function openDocument(envelope: PrivateDocumentEnvelope, passphrase: string, owner: string, documentId: string): Promise<ArrayBuffer> {
  if (envelope.version !== 1 || envelope.salt.length !== 16 || envelope.iv.length !== 12 ||
      envelope.ciphertext.byteLength <= 16 || envelope.ciphertext.byteLength > MAX_BYTES + 16) throw new Error("Invalid document envelope");
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: envelope.iv, additionalData: aad(owner, documentId), tagLength: 128 },
    await key(passphrase, envelope.salt), envelope.ciphertext);
}
