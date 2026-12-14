import "server-only";
import {
  randomBytes,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";

function requireEncryptionKey(): Buffer {
  const value =
    process.env.SKIPPER_CORRESPONDENCE_ENCRYPTION_KEY?.trim();

  if (!value || !/^[a-fA-F0-9]{64}$/.test(value)) {
    throw new Error(
      "SKIPPER correspondence encryption is unavailable."
    );
  }

  return Buffer.from(value, "hex");
}

export function encryptSkipperCorrespondence(
  plaintext: string,
  recordId: string
): string {
  const key = requireEncryptionKey();
  const iv = randomBytes(12);

  const cipher = createCipheriv("aes-256-gcm", key, iv);

  cipher.setAAD(
    Buffer.from("skipper-correspondence:v1:" + recordId)
  );

  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);

  return [
    "v1",
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

export function decryptSkipperCorrespondence(
  encrypted: string,
  recordId: string
): string {
  const key = requireEncryptionKey();
  const parts = encrypted.split(".");

  if (
    parts.length !== 4 ||
    parts[0] !== "v1" ||
    !/^[A-Za-z0-9_-]{16}$/.test(parts[1]) ||
    !/^[A-Za-z0-9_-]{22}$/.test(parts[2]) ||
    !/^[A-Za-z0-9_-]*$/.test(parts[3])
  ) {
    throw new Error("Invalid encrypted correspondence.");
  }

  const iv = Buffer.from(parts[1], "base64url");
  const tag = Buffer.from(parts[2], "base64url");
  const ciphertext = Buffer.from(parts[3], "base64url");

  const decipher = createDecipheriv(
    "aes-256-gcm", key, iv
  );

  decipher.setAAD(
    Buffer.from("skipper-correspondence:v1:" + recordId)
  );

  decipher.setAuthTag(tag);

  return Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]).toString("utf8");
}
