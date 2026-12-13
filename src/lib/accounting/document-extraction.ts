import { extractWorkbook } from "./workbook-extraction";
import { extractStatementCsv } from "./statement-csv";
import { extractPdfEvidence } from "./pdf-source-extraction";
import { identifySignedPdfRows } from "./pdf-signed-row-parser";
import { validatePdfCandidates } from "./pdf-transaction-evidence";
import { recognizeLocalFinancialImage } from "./tesseract-ocr";
type Source = { documentId:string; accountId:string; currency:string };
type Mapping = Parameters<typeof extractStatementCsv>[2];
export async function extractFinancialDocument(input: {name:string;bytes:Uint8Array;source:Source;csvMapping?:Mapping;pdfSignedLayout?:{positiveMeans:"deposit"|"withdrawal"}}) {
  const {name,bytes,source} = input;
  try {
    if (!bytes.length || bytes.length > 50*1024*1024) throw new Error("Invalid document size");
    if (!source.documentId || !source.accountId || !source.currency) throw new Error("Missing source metadata");
    if (/\.csv$/i.test(name)) {
      if (!input.csvMapping) return {status:"review_required" as const,reason:"CSV column mapping required",records:[]};
      const result = extractStatementCsv(new TextDecoder("utf-8",{fatal:true}).decode(bytes),source,input.csvMapping);
      return {status:"review_required" as const,reason:"Confirm extracted rows and reconcile statement",...result};
    }
    if (/\.xlsx$/i.test(name)) {
      if (!input.csvMapping) return {status:"review_required" as const,reason:"Workbook column mapping required",records:[]};
      return {status:"review_required" as const,reason:"Confirm workbook rows and reconcile",...extractWorkbook(bytes,source,input.csvMapping)};
    }
    if (/\.pdf$/i.test(name)) {
      const pages = await extractPdfEvidence(bytes);
      if (!input.pdfSignedLayout) return {status:"review_required" as const,reason:"Confirm statement layout or OCR requirements",pages,records:[]};
      if (pages.some(p=>p.status==="ocr_required")) return {status:"review_required" as const,reason:"One or more PDF pages require OCR; incomplete statement must not be posted",pages,records:[]};
      const identified = identifySignedPdfRows(pages,input.pdfSignedLayout.positiveMeans);
      const validated = validatePdfCandidates(pages,identified.candidates,source);
      return {status:"review_required" as const,reason:"Confirm PDF candidates and reconcile statement",pages,records:validated.records,review:[...identified.review,...validated.review]};
    }
    if (/\.(png|jpe?g|webp|bmp)$/i.test(name)) {
      const ext=name.split(".").pop()!.toLowerCase();
      const mime=ext==="jpg"||ext==="jpeg"?"image/jpeg":"image/"+ext;
      const ocrEvidence=await recognizeLocalFinancialImage(bytes,mime);
      const pages = [{page:1,text:ocrEvidence.text,status:"ocr_extracted" as const}];
      if (!input.pdfSignedLayout) return {status:"review_required" as const,reason:"Confirm image statement layout",ocrEvidence,records:[]};
      const identified=identifySignedPdfRows(pages,input.pdfSignedLayout.positiveMeans);
      const validated=validatePdfCandidates(pages,identified.candidates,source);
      return {status:"review_required" as const,reason:"Verify OCR candidates against original image",ocrEvidence,records:validated.records,review:[...identified.review,...validated.review]};
    }
    if (/\.(gif|tiff?)$/i.test(name)) return {status:"unsupported" as const,reason:"Convert image to PNG or JPEG before OCR",records:[]};
    return {status:"unsupported" as const,reason:"No extractor configured for document type",records:[]};
  } catch(error) {
    return {status:"failed" as const,reason:error instanceof Error?error.message:"Extraction failed",records:[]};
  }
}
