import { summarizeCalendarPeriods, reconcileStatement, type ReviewedTransaction } from "./private-transaction-review";
export type StatementScope = { owner: string; entityId: string; accountId: string; documentId: string };
export type ScopedStatement = { scope: StatementScope; rows: ReviewedTransaction[]; rejectedCount: number };
function validateScope(scope: StatementScope) {
  for (const key of ["owner","entityId","accountId","documentId"] as const) {
    if (typeof scope[key] !== "string" || !scope[key].trim() || scope[key].length > 128) throw new Error("Invalid statement scope");
  }
}
export function reportEntityAccounts(statements: ScopedStatement[], owner: string, entityId: string, year: number) {
  const accounts = new Map<string, ReviewedTransaction[]>();
  const documents = new Set<string>();
  let rejectedCount = 0;
  for (const statement of statements) {
    validateScope(statement.scope);
    if (statement.scope.owner !== owner) throw new Error("Owner mismatch");
    if (statement.scope.entityId !== entityId) continue;
    if (documents.has(statement.scope.documentId)) throw new Error("Repeated source document");
    documents.add(statement.scope.documentId);
    if (!Number.isSafeInteger(statement.rejectedCount) || statement.rejectedCount < 0) throw new Error("Invalid rejected count");
    rejectedCount += statement.rejectedCount;
    if (!Number.isSafeInteger(rejectedCount)) throw new Error("Unsafe rejected count");
    const rows = accounts.get(statement.scope.accountId) ?? [];
    for (const row of statement.rows) rows.push(row);
    accounts.set(statement.scope.accountId, rows);
  }
  return { entityId, year, rejectedCount, accounts: Array.from(accounts, ([accountId, rows]) => ({
    accountId, ...summarizeCalendarPeriods(rows, year)
  })), consolidated: false as const };
}
export function reconcileScopedStatement(statement: ScopedStatement, expected: StatementScope, openingCents: number, closingCents: number) {
  validateScope(expected); validateScope(statement.scope);
  for (const key of ["owner","entityId","accountId","documentId"] as const) {
    if (statement.scope[key] !== expected[key]) throw new Error("Statement scope mismatch");
  }
  return reconcileStatement(statement.rows, openingCents, closingCents, statement.rejectedCount);
}
