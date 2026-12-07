import { verifyToken } from "../auth";

export function privateVaultOwner(memberToken: string): number | null {
  // Financial access must fail closed if signing configuration is missing.
  if (!process.env.JWT_SECRET?.trim() || process.env.JWT_SECRET === "fallback-secret") return null;
  if (!memberToken.trim()) return null;
  const payload = verifyToken(memberToken);
  if (!payload || typeof payload !== "object") return null;
  const raw = payload.userId ?? payload.id;
  const id = typeof raw === "number" ? raw : typeof raw === "string" && /^[1-9][0-9]*$/.test(raw) ? Number(raw) : NaN;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
