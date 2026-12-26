import { parseSkipperDatabaseInteger } from "./skipper-database-integer";
import type { RegistrationAudienceCounts } from "./skipper-registration-audience-types";

type Base = Pick<RegistrationAudienceCounts, "total" | "today" | "pending" | "approved" | "generatedAt">;

function rowsEvidence(rows: unknown): Record<string, unknown> | null {
  if (!Array.isArray(rows) || rows.length !== 1 || !rows[0] || typeof rows[0] !== "object") return null;
  return rows[0] as Record<string, unknown>;
}

export function decodeRegistrationBase(rows: unknown, generatedAt: string): Base {
  const row = rowsEvidence(rows);
  if (!row) throw new Error("Registration counts unavailable");
  const [total, today, pending] = [row.total, row.today, row.pending].map(parseSkipperDatabaseInteger);
  if (![total, today, pending].every(Number.isSafeInteger) || today > total || pending > total) {
    throw new Error("Invalid registration count evidence");
  }
  return { total, today, pending, approved: total - pending, generatedAt };
}

export function decodeRegistrationPreflight(base: Base, cohort: unknown, incoming: unknown, sent: unknown): RegistrationAudienceCounts {
  const unavailable = { ...base, verifiedEligible: null, queuedEligible: null, matchedResponses: null, contacted: null };
  const row = rowsEvidence(cohort), replies = rowsEvidence(incoming), contacted = rowsEvidence(sent);
  if (!row || !replies || !contacted) return unavailable;
  const values = [row.pending, row.verifiedEligible, row.queuedEligible, replies.matchedResponses, contacted.contacted].map(parseSkipperDatabaseInteger);
  // Reject inconsistent membership totals and invalid or malformed evidence.
  if (values.some(v => !Number.isSafeInteger(v) || v < 0) || values[0] !== base.pending || values[2] > values[1] || values[1] > base.pending || values[4] > base.pending) return unavailable;
  return { ...base, verifiedEligible: values[1], queuedEligible: values[2], matchedResponses: values[3], contacted: values[4] };
}
