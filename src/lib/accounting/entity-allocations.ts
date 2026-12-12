/** Shared ledger allocation primitives. No tax treatment is inferred from cash direction. */
export type CashDirection = "deposit" | "withdrawal";
export type Classification = "income" | "expense" | "gift" | "donation" | "loan" | "transfer" | "refund" | "distribution" | "capital_contribution" | "personal" | "unclassified";
export interface SourceTransaction {
  id: string;
  accountId: string;
  sourceDocumentId: string;
  sourceRow: string;
  date: string;
  description: string;
  direction: CashDirection;
  amountCents: number;
  currency: string;
}
export interface EntityAllocation {
  entityId: string;
  amountCents: number;
  classification: Classification;
  confirmed: boolean;
}
export function validateAllocations(transaction: SourceTransaction, allocations: readonly EntityAllocation[]): string[] {
  const errors: string[] = [];
  if (!Number.isSafeInteger(transaction.amountCents) || transaction.amountCents <= 0) errors.push("Invalid transaction amount");
  if (!transaction.sourceDocumentId || !transaction.sourceRow || !transaction.accountId) errors.push("Missing source provenance");
  if (!allocations.length) errors.push("Entity allocation required");
  let total = 0;
  for (const allocation of allocations) {
    if (!allocation.entityId.trim()) errors.push("Entity required");
    if (!Number.isSafeInteger(allocation.amountCents) || allocation.amountCents <= 0) errors.push("Invalid allocation amount");
    else total += allocation.amountCents;
    if (!allocation.confirmed || allocation.classification === "unclassified") errors.push("Classification requires review");
  }
  if (!Number.isSafeInteger(total) || total !== transaction.amountCents) errors.push("Allocations must equal source transaction amount");
  return errors;
}
