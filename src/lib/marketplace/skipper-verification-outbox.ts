import {
  randomBytes,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";

import type {
  RegistrationConnection
} from "@/lib/marketplace/registration";

function encryptionKey(): Buffer {
  const value =
    process.env.SKIPPER_VERIFICATION_OUTBOX_KEY;

  if (!value || !/^[a-fA-F0-9]{64}$/.test(value)) {
    throw new Error(
      "Verification delivery encryption unavailable."
    );
  }

  return Buffer.from(value, "hex");
}

function associatedData(
  memberId: number,
  recipientEmail: string
): Buffer {
  if (
    !Number.isSafeInteger(memberId) ||
    memberId <= 0 ||
    typeof recipientEmail !== "string" ||
    recipientEmail.length > 254 ||
    recipientEmail !== recipientEmail.trim().toLowerCase() ||
    !/^[^\s@,;<>\x00-\x1f\x7f]+@[^\s@,;<>\x00-\x1f\x7f]+\.[^\s@,;<>\x00-\x1f\x7f]+$/.test(recipientEmail)
  ) {
    throw new Error("Invalid verification identity.");
  }

  return Buffer.from(JSON.stringify([
    "skipper-verification-outbox-v1",
    memberId,
    recipientEmail
  ]), "utf8");
}

export function encryptSkipperVerificationCredential(
  token: string,
  memberId: number,
  recipientEmail: string
): string {
  if (!/^[a-f0-9]{64}$/.test(token)) {
    throw new Error("Invalid verification credential.");
  }

  const iv = randomBytes(12);

  const cipher = createCipheriv(
    "aes-256-gcm",
    encryptionKey(),
    iv
  );

  cipher.setAAD(
    associatedData(memberId, recipientEmail)
  );

  const encrypted = Buffer.concat([
    cipher.update(token, "utf8"),
    cipher.final()
  ]);

  return [
    "v1",
    iv.toString("hex"),
    cipher.getAuthTag().toString("hex"),
    encrypted.toString("hex")
  ].join(".");
}

export function decryptSkipperVerificationCredential(
  envelope: string,
  memberId: number,
  recipientEmail: string
): string {
  const parts = envelope.split(".");

  if (
    parts.length !== 4 ||
    parts[0] !== "v1" ||
    !/^[a-f0-9]{24}$/.test(parts[1]) ||
    !/^[a-f0-9]{32}$/.test(parts[2]) ||
    !/^[a-f0-9]{128}$/.test(parts[3])
  ) {
    throw new Error("Invalid encrypted credential.");
  }

  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(parts[1], "hex")
  );

  decipher.setAAD(
    associatedData(memberId, recipientEmail)
  );

  decipher.setAuthTag(
    Buffer.from(parts[2], "hex")
  );

  const token = Buffer.concat([
    decipher.update(Buffer.from(parts[3], "hex")),
    decipher.final()
  ]).toString("utf8");

  if (!/^[a-f0-9]{64}$/.test(token)) {
    throw new Error("Invalid decrypted credential.");
  }

  return token;
}

/**
 * Must execute inside the registration transaction.
 * No provider operation occurs here.
 */
export async function enqueueSkipperVerification(
  db: RegistrationConnection,
  memberId: number,
  recipientEmail: string,
  token: string
): Promise<void> {
  const encryptedToken =
    encryptSkipperVerificationCredential(
      token, memberId, recipientEmail
    );

  const [result] = await db.execute(
    `INSERT INTO skipper_verification_outbox
       (memberId, recipientEmail, encryptedToken,
        status, createdAt, expiresAt)
     SELECT memberId, recipientEmail, ?,
       'queued', UTC_TIMESTAMP(), expiresAt
     FROM skipper_email_verifications
     WHERE memberId = ?
       AND BINARY recipientEmail = BINARY ?
       AND consumedAt IS NULL
       AND revokedAt IS NULL
       AND expiresAt > UTC_TIMESTAMP()`,
    [encryptedToken, memberId, recipientEmail]
  );

  if (result.affectedRows !== 1) {
    throw new Error(
      "Verification delivery could not be queued."
    );
  }
}
