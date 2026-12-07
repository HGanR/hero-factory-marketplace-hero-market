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
