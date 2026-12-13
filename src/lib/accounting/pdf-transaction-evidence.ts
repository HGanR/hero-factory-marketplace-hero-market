import type { PdfPageEvidence } from "./pdf-source-extraction";
import type { SourceTransaction } from "./entity-allocations";

export interface PdfCandidate {
  page: number;
  start: number;
  end: number;
  date: string;
  description: string;
  amountLiteral: string;
  direction: "deposit" | "withdrawal";
}
/** Candidate generation and direction confirmation are separate review steps. */
export function validatePdfCandidates(pages: readonly PdfPageEvidence[], candidates: readonly PdfCandidate[], source: {documentId:string;accountId:string;currency:string}) {
  const records: SourceTransaction[] = [];
  const review: {candidate: PdfCandidate; reason: string}[] = [];
  const seen = new Set<string>();
  for (const c of candidates) {
    try {
      const page = pages.find(p => p.page === c.page);
      if (!page || (page.status !== "text_extracted" && page.status !== "ocr_extracted") || !Number.isSafeInteger(c.start) || !Number.isSafeInteger(c.end) || c.start < 0 || c.end <= c.start || c.end > page.text.length) throw new Error("Missing source span");
      const span = page.text.slice(c.start,c.end);
      if (!c.description.trim() || !span.includes(c.description) || !span.includes(c.date)) throw new Error("Date or description not present in source span");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(c.date) || !Number.isFinite(Date.parse(c.date)) || new Date(c.date).toISOString().slice(0,10) !== c.date) throw new Error("Date requires review");
      if (!/^\d+(?:\.\d{1,2})?$/.test(c.amountLiteral)) throw new Error("Amount format requires review");
      const escaped = c.amountLiteral.replace(/\./g,"\\.");
      if (!new RegExp("(?:^|[^0-9.,])" + escaped + "(?![0-9.,])").test(span)) throw new Error("Amount not present in source span");
      const [whole, fraction = ""] = c.amountLiteral.split(".");
      const amountCents = Number(whole)*100 + Number(fraction.padEnd(2,"0"));
      if (!Number.isSafeInteger(amountCents) || amountCents <= 0) throw new Error("Invalid amount");
      if (c.direction !== "deposit" && c.direction !== "withdrawal") throw new Error("Invalid direction");
      const key = c.page + ":" + c.start + ":" + c.end;
      if (seen.has(key)) throw new Error("Duplicate source span");
      seen.add(key);
      records.push({id:source.documentId+":"+key,sourceDocumentId:source.documentId,sourceRow:key,accountId:source.accountId,currency:source.currency,date:c.date,description:c.description,direction:c.direction,amountCents});
    } catch(e) { review.push({candidate:c,reason:e instanceof Error ? e.message : "Invalid evidence"}); }
  }
  return { records, review, requiresHumanConfirmation: true as const };
}
