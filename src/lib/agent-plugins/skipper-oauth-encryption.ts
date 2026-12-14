import "server-only";
import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto";

function key(): Buffer {
  const value = process.env.SKIPPER_OAUTH_ENCRYPTION_KEY;
  if (!value || !/^[0-9a-fA-F]{64}$/.test(value)) {
    throw new Error("SKIPPER OAuth encryption unavailable.");
  }
  return Buffer.from(value, "hex");
}

export function assertSkipperOAuthEncryption(): void { key(); }

type Kind = "access" | "refresh";
function aad(agentId: string, kind: Kind): Buffer {
  return Buffer.from(JSON.stringify(["skipper-oauth", "v1", agentId, kind]));
}

export function encryptSkipperOAuthToken(value: string, agentId: string, kind: Kind): string {
  if (!value) throw new Error("Empty SKIPPER OAuth credential.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(aad(agentId, kind));
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

export function decryptSkipperOAuthToken(value: string, agentId: string, kind: Kind): string {
  const secret = key();
  const [version, nonce, tag, data, ...extra] = value.split(".");
  if (version !== "v1" || extra.length || !nonce || !tag || !data ||
      !/^[A-Za-z0-9_-]{16}$/.test(nonce) ||
      !/^[A-Za-z0-9_-]{22}$/.test(tag) ||
      !/^[A-Za-z0-9_-]+$/.test(data)) {
    throw new Error("Invalid SKIPPER OAuth credential; reconnect required.");
  }
  const decode = (s: string) => {
    const b = Buffer.from(s, "base64url");
    if (b.toString("base64url") !== s) throw new Error("Invalid SKIPPER OAuth credential.");
    return b;
  };
  const decipher = createDecipheriv("aes-256-gcm", secret, decode(nonce));
  decipher.setAAD(aad(agentId, kind));
  decipher.setAuthTag(decode(tag));
  return Buffer.concat([decipher.update(decode(data)), decipher.final()]).toString("utf8");
}
