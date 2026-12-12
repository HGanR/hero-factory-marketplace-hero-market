import { extractText, getDocumentProxy } from "unpdf";

export type PdfPageEvidence = { page: number; text: string; status: "text_extracted" | "ocr_required" };
export async function extractPdfEvidence(bytes: Uint8Array): Promise<PdfPageEvidence[]> {
  if (!bytes.length || bytes.length > 50 * 1024 * 1024) throw new Error("Invalid PDF size");
  const pdf = await getDocumentProxy(bytes);
  try {
    if (pdf.numPages > 1000) throw new Error("PDF page limit exceeded");
    const result = await extractText(pdf, { mergePages: false });
    if (!Array.isArray(result.text) || result.text.length !== pdf.numPages) throw new Error("PDF page extraction mismatch");
    return result.text.map((text, index) => ({
      page: index + 1,
      text,
      status: text.trim() ? "text_extracted" : "ocr_required"
    }));
  } finally {
    await pdf.destroy();
  }
}
