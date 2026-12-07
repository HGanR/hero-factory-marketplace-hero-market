const enums: Record<string, readonly string[]> = {
  quarterLabel: ["Q1", "Q2", "Q3", "Q4"],
  sourceType: ["missing_document", "document_review", "ledger_unresolved", "form_support_gap", "incomplete_quarter", "handoff_deficiency", "manual"],
  status: ["open", "in_progress", "waiting_on_client", "resolved", "waived"],
  reviewerStatus: ["pending_review", "supporting_attached", "needs_followup", "cleared"],
  supportGapStatus: ["open", "resolved", "waived", "still_missing"],
};

export function sanitizeAccountingAuditMetadata(input?: Record<string, unknown>): Record<string, string | number> | null {
  if (!input) return null;
  const safe: Record<string, string | number> = {};
  for (const [key, allowed] of Object.entries(enums)) {
    const value = input[key];
    if (typeof value === "string" && allowed.includes(value)) safe[key] = value;
  }
  const year = input.taxYear;
  if (typeof year === "number" && Number.isInteger(year) && year >= 2000 && year <= 2100) safe.taxYear = year;
  const percent = input.handoffPercent;
  if (typeof percent === "number" && Number.isFinite(percent) && percent >= 0 && percent <= 100) safe.handoffPercent = percent;
  return Object.keys(safe).length ? safe : null;
}
