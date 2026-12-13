import type { PdfPageEvidence } from "./pdf-source-extraction";
import type { PdfCandidate } from "./pdf-transaction-evidence";

/** Only for explicitly selected ISO-date, description, signed-amount layouts.
 * Never use for statements with running balances or separate debit/credit columns.
 */
export function identifySignedPdfRows(pages: readonly PdfPageEvidence[], positiveMeans: "deposit" | "withdrawal") {
  const candidates: PdfCandidate[] = [];
  const review: {page:number;start:number;reason:string}[] = [];
  for (const page of pages) {
    if (page.status !== "text_extracted" && page.status !== "ocr_extracted") { review.push({page:page.page,start:0,reason:"OCR required"}); continue; }
    for (const match of page.text.matchAll(/[^\r\n]+/g)) {
      const line = match[0], start = match.index ?? 0;
      const row = /^\s*(\d{4}-\d{2}-\d{2})\s+(.+?)\s+([+-])(\d+\.\d{2})\s*$/.exec(line);
      if (!row || /\d+\.\d{2}/.test(row[2])) {
        if (line.trim()) review.push({page:page.page,start,reason:"Unmapped or ambiguous source line"});
        continue;
      }
      const [,date,description,sign,amountLiteral] = row;
      candidates.push({page:page.page,start,end:start+line.length,date,description,amountLiteral,direction:sign==="+"?positiveMeans:positiveMeans==="deposit"?"withdrawal":"deposit"});
    }
  }
  return {candidates,review,requiresHumanConfirmation:true as const};
}
