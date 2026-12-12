/** Preflight policy only. Archive reader must enforce these limits during streaming extraction. */
export const archiveLimits = { entries: 1000, entryBytes: 50 * 1024 * 1024, totalBytes: 1024 * 1024 * 1024, expansionRatio: 200 } as const;
export type ArchiveEntry = { path: string; compressedBytes: number; uncompressedBytes: number; kind: "file" | "directory" | "symlink" | "other"; encrypted?: boolean };
export type IntakeDecision = { path: string; accepted: boolean; reason?: string };
const supported = /\.(pdf|png|jpe?g|tiff?|csv|xlsx|txt|docx)$/i;
export function preflightArchive(entries: readonly ArchiveEntry[]): IntakeDecision[] {
  if (entries.length > archiveLimits.entries) throw new Error("Archive entry limit exceeded");
  let total = 0;
  const seen = new Set<string>();
  return entries.map(entry => {
    const path = entry.path.replace(/\\/g, "/").normalize("NFC");
    const reject = (reason: string): IntakeDecision => ({ path, accepted: false, reason });
    if (!path || path.startsWith("/") || /^[a-z]:/i.test(path) || path.includes("\0") || path.split("/").some(part => part === ".." || part === ".")) return reject("Unsafe path");
    if (entry.kind !== "file") return reject("Not a regular file");
    if (entry.encrypted) return reject("Encrypted entry");
    if (![entry.compressedBytes, entry.uncompressedBytes].every(n => Number.isSafeInteger(n) && n >= 0)) return reject("Invalid size");
    if (entry.uncompressedBytes > archiveLimits.entryBytes || entry.uncompressedBytes > Math.max(1, entry.compressedBytes) * archiveLimits.expansionRatio) return reject("Expansion limit exceeded");
    total += entry.uncompressedBytes;
    if (total > archiveLimits.totalBytes) return reject("Archive byte budget exceeded");
    const key = path.toLowerCase();
    if (seen.has(key)) return reject("Duplicate path");
    seen.add(key);
    if (!supported.test(path)) return reject("Unsupported document type");
    return { path, accepted: true };
  });
}
export type ExtractionOutcome<T> =
  | { status: "extracted"; documentId: string; records: readonly T[] }
  | { status: "review_required" | "failed" | "unsupported" | "duplicate"; documentId: string; reason: string };
