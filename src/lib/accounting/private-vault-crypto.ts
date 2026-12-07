// Browser-only cryptographic primitive. Callers must supply an authenticated owner
// and keep the passphrase/key out of persistent browser storage.
export type VaultEnvelope = {
  version: 1;
  salt: number[];
  iv: number[];
  ciphertext: number[];
};

const encoder = new TextEncoder();
const ITERATIONS = 600_000;

async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>) {
  if (passphrase.length < 12) throw new Error("Vault passphrase must be at least 12 characters");
  const material = await crypto.subtle.importKey(
    "raw", encoder.encode(passphrase), "PBKDF2", false, ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]
  );
}

function context(owner: string, record: string) {
  if (!owner || !record) throw new Error("Vault owner and record are required");
  return encoder.encode(JSON.stringify(["financial-vault", 1, owner, record]));
}

export async function sealFinancialRecord(
  value: unknown, passphrase: string, owner: string, record: string
): Promise<VaultEnvelope> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const plaintext = encoder.encode(JSON.stringify(value));
  try {
    const encrypted = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: context(owner, record), tagLength: 128 },
      key, plaintext
    );
    return { version: 1, salt: Array.from(salt), iv: Array.from(iv), ciphertext: Array.from(new Uint8Array(encrypted)) };
  } finally {
    plaintext.fill(0);
  }
}

export async function openFinancialRecord(
  envelope: VaultEnvelope, passphrase: string, owner: string, record: string
): Promise<unknown> {
  if (envelope.version !== 1 || envelope.salt.length !== 16 || envelope.iv.length !== 12 || envelope.ciphertext.length < 16) {
    throw new Error("Invalid vault envelope");
  }
  const key = await deriveKey(passphrase, new Uint8Array(envelope.salt));
  const plaintext = new Uint8Array(await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: new Uint8Array(envelope.iv), additionalData: context(owner, record), tagLength: 128 },
    key, new Uint8Array(envelope.ciphertext)
  ));
  try {
    return JSON.parse(new TextDecoder().decode(plaintext));
  } finally {
    plaintext.fill(0);
  }
}
