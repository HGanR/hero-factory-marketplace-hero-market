import type { SourceTransaction } from "./entity-allocations";

export interface StatementPeriod {
  accountId: string;
  currency: string;
  openingBalanceCents: number;
  closingBalanceCents: number;
}

export function reconcileStatement(period: StatementPeriod, rows: readonly SourceTransaction[]) {
  const errors: string[] = [];
  const seen = new Set<string>();
  let depositsCents = 0;
  let withdrawalsCents = 0;
  if (![period.openingBalanceCents, period.closingBalanceCents].every(Number.isSafeInteger)) errors.push("Invalid statement balance");
  for (const row of rows) {
    if (row.accountId !== period.accountId || row.currency !== period.currency) { errors.push("Account or currency mismatch"); continue; }
    if (!Number.isSafeInteger(row.amountCents) || row.amountCents <= 0) { errors.push("Invalid amount"); continue; }
    if (!row.sourceDocumentId || !row.sourceRow) { errors.push("Missing source reference"); continue; }
    const key = JSON.stringify([row.sourceDocumentId, row.sourceRow]);
    if (seen.has(key)) { errors.push("Duplicate source row"); continue; }
    seen.add(key);
    if (row.direction === "deposit") depositsCents += row.amountCents;
    else if (row.direction === "withdrawal") withdrawalsCents += row.amountCents;
    else errors.push("Invalid cash direction");
  }
  const calculatedClosingCents = period.openingBalanceCents + depositsCents - withdrawalsCents;
  const differenceCents = period.closingBalanceCents - calculatedClosingCents;
  if (![depositsCents, withdrawalsCents, calculatedClosingCents, differenceCents].every(Number.isSafeInteger)) errors.push("Amount exceeds safe integer range");
  return { depositsCents, withdrawalsCents, calculatedClosingCents, differenceCents, errors, reconciled: errors.length === 0 && differenceCents === 0 };
}
