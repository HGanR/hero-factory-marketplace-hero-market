import type { normalizeFinancialCsv } from "./private-document-analysis";
type Transaction = ReturnType<typeof normalizeFinancialCsv>["transactions"][number];
export const categories = ["operating_revenue","operating_expense","internal_transfer","capital_contribution","distribution","loan_proceeds","loan_repayment","asset_purchase","other"] as const;
export type Category = typeof categories[number];
export type ReviewedTransaction = Transaction & { suggestion: Category | null; category: Category | null; duplicateDisposition: "include" | "exclude" | null };
export function prepareTransactionReview(rows: Transaction[]): ReviewedTransaction[] {
  return rows.map(row => {
    const d = row.description.toLowerCase();
    const candidates: Category[] = [];
    if (/\b(internal transfer|transfer between accounts)\b/.test(d)) candidates.push("internal_transfer");
    if (row.cents > 0 && /\b(capital contribution|owner contribution)\b/.test(d)) candidates.push("capital_contribution");
    if (row.cents < 0 && /\b(owner distribution|owner draw)\b/.test(d)) candidates.push("distribution");
    if (row.cents > 0 && /\bloan proceeds\b/.test(d)) candidates.push("loan_proceeds");
    if (row.cents < 0 && /\bloan repayment\b/.test(d)) candidates.push("loan_repayment");
    return {...row, suggestion:candidates.length===1?candidates[0]:null, category:null, duplicateDisposition:null};
  });
}
export function summarizeReviewedTransactions(rows: ReviewedTransaction[]) {
  const totals = Object.fromEntries(categories.map(c=>[c,{inflowCents:0,outflowCents:0}])) as Record<Category,{inflowCents:number;outflowCents:number}>;
  let pending=0, excluded=0, included=0;
  for(const row of rows) {
    if(row.possibleDuplicate && row.duplicateDisposition==="exclude") {excluded++;continue;}
    if(!row.category || !categories.includes(row.category) || (row.possibleDuplicate && row.duplicateDisposition!=="include")) {pending++;continue;}
    if(!Number.isSafeInteger(row.cents)) throw new Error("Invalid amount");
    const bucket=totals[row.category], key=row.cents<0?"outflowCents":"inflowCents";
    const next=bucket[key]+Math.abs(row.cents);
    if(!Number.isSafeInteger(next)) throw new Error("Total exceeds safe range");
    bucket[key]=next; included++;
  }
  return {totals,pending,excluded,included,complete:pending===0};
}

/** Calendar periods only; fiscal-year reporting requires separate configuration. */
export function summarizeCalendarPeriods(rows: ReviewedTransaction[], year: number) {
  if (!Number.isInteger(year) || year < 1900 || year > 9999) throw new Error("Invalid reporting year");
  const selected = rows.filter(r => r.date.slice(0,4) === String(year));
  const months = Array.from({length:12},(_,i)=>selected.filter(r=>Number(r.date.slice(5,7))===i+1));
  return {
    year,
    annual: summarizeReviewedTransactions(selected),
    monthly: months.map((r,i)=>({month:i+1,...summarizeReviewedTransactions(r)})),
    quarterly: Array.from({length:4},(_,i)=>({quarter:i+1,...summarizeReviewedTransactions(months.slice(i*3,i*3+3).flat())})),
    outsideYear: rows.length-selected.length
  };
}
/** Reconcile a single account statement, not a combined multi-account ledger. */
export function reconcileStatement(rows: ReviewedTransaction[], openingCents: number, closingCents: number, rejectedCount: number) {
  if (![openingCents,closingCents,rejectedCount].every(Number.isSafeInteger) || rejectedCount<0) throw new Error("Invalid reconciliation inputs");
  let movement=0, unresolved=0;
  for (const row of rows) {
    if(row.possibleDuplicate && row.duplicateDisposition==="exclude") continue;
    if(row.possibleDuplicate && row.duplicateDisposition!=="include") {unresolved++;continue;}
    if(!Number.isSafeInteger(row.cents)) throw new Error("Invalid amount");
    movement+=row.cents;
    if(!Number.isSafeInteger(movement)) throw new Error("Unsafe total");
  }
  const expectedClosingCents=openingCents+movement;
  const differenceCents=closingCents-expectedClosingCents;
  if(!Number.isSafeInteger(expectedClosingCents)||!Number.isSafeInteger(differenceCents)) throw new Error("Unsafe balance");
  return {movementCents:movement,expectedClosingCents,differenceCents,unresolved,rejectedCount,balanced:differenceCents===0 && unresolved===0 && rejectedCount===0};
}
