import type { exportPrivateDocument } from "./private-document-store";
type Backup = Awaited<ReturnType<typeof exportPrivateDocument>>;
const MAGIC = "TROO-DOCUMENT-BACKUP";
const MAX = 25 * 1024 * 1024 + 16;
const MAX_HEADER = 65536;
export function encodeDocumentBackup(record: Backup): Blob {
  const { envelope, ...rest } = record;
  const header = new TextEncoder().encode(JSON.stringify({ magic: MAGIC, version: 1, ...rest, salt: Array.from(envelope.salt), iv: Array.from(envelope.iv) }));
  if (header.length > MAX_HEADER || envelope.ciphertext.byteLength > MAX) throw new Error("Backup exceeds limits");
  const prefix = new ArrayBuffer(4);
  new DataView(prefix).setUint32(0, header.length);
  return new Blob([prefix, header, envelope.ciphertext], { type: "application/octet-stream" });
}
export async function decodeDocumentBackup(file: Blob): Promise<Backup> {
  if (file.size < 21 || file.size > MAX + MAX_HEADER + 4) throw new Error("Invalid backup size");
  const length = new DataView(await file.slice(0, 4).arrayBuffer()).getUint32(0);
  if (!length || length > MAX_HEADER || file.size - 4 - length <= 16 || file.size - 4 - length > MAX) throw new Error("Invalid backup framing");
  const h = JSON.parse(await file.slice(4, 4 + length).text());
  const validBytes = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every(x => Number.isInteger(x) && x >= 0 && x <= 255);
  if (!h || h.magic !== MAGIC || h.version !== 1 || typeof h.owner !== "string" || !/^\d+$/.test(h.owner) ||
      typeof h.id !== "string" || !/^[0-9a-f-]{36}$/i.test(h.id) || !validBytes(h.salt, 16) || !validBytes(h.iv, 12)) throw new Error("Invalid backup header");
  const m = h.metadata;
  if (m !== undefined && (!m || m.version !== 1 || !validBytes(m.salt, 16) || !validBytes(m.iv, 12) ||
      !Array.isArray(m.ciphertext) || m.ciphertext.length < 16 || m.ciphertext.length > 8192 || !validBytes(m.ciphertext, m.ciphertext.length))) throw new Error("Invalid backup metadata");
  return { owner: h.owner, id: h.id, metadata: m, envelope: { version: 1, salt: new Uint8Array(h.salt), iv: new Uint8Array(h.iv), ciphertext: await file.slice(4 + length).arrayBuffer() } };
}
