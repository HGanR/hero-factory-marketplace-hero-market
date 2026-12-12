import { extractText, getDocumentProxy } from "unpdf";

import { recognizeLocalFinancialImage } from "./tesseract-ocr";

export type PdfPageEvidence = { page: number; text: string; status: "text_extracted" | "ocr_required" | "ocr_extracted"; confidence?: number | null; error?: string };
export async function extractPdfEvidence(bytes: Uint8Array): Promise<PdfPageEvidence[]> {
  if (!bytes.length || bytes.length > 50 * 1024 * 1024) throw new Error("Invalid PDF size");
  const pdf = await getDocumentProxy(bytes);
  try {
    if (pdf.numPages > 1000) throw new Error("PDF page limit exceeded");
    const result = await extractText(pdf, { mergePages: false });
    if (!Array.isArray(result.text) || result.text.length !== pdf.numPages) throw new Error("PDF page extraction mismatch");
    const pages: PdfPageEvidence[] = [];
    let scanned = 0;
    for (let index=0; index<result.text.length; index++) {
      const text=result.text[index];
      if(text.trim()){pages.push({page:index+1,text,status:"text_extracted"});continue;}
      const evidence:PdfPageEvidence={page:index+1,text:"",status:"ocr_required"};
      pages.push(evidence);
      if(++scanned>50){evidence.error="Scanned page limit exceeded; split PDF into smaller files";continue;}
      if(typeof document==="undefined"){evidence.error="Browser required for scanned PDF OCR";continue;}
      const canvas=document.createElement("canvas");
      try {
        const page=await pdf.getPage(index+1);
        try {
          const base=page.getViewport({scale:1});
          const scale=Math.min(3,Math.sqrt(12000000/(base.width*base.height)),4096/base.width,4096/base.height);
          const viewport=page.getViewport({scale});
          canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
          const context=canvas.getContext("2d");
          if(!context)throw new Error("Canvas unavailable");
          await page.render({canvasContext:context,canvas,viewport}).promise;
          const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error("Page encoding failed")),"image/png"));
          const ocr=await recognizeLocalFinancialImage(new Uint8Array(await blob.arrayBuffer()),"image/png");
          evidence.text=ocr.text;evidence.confidence=ocr.confidence;evidence.status="ocr_extracted";
        }finally{page.cleanup();}
      }catch(error){evidence.error=error instanceof Error?error.message:"Page OCR failed";}
      finally{canvas.width=0;canvas.height=0;}
    }
    return pages;
  } finally {
    await pdf.destroy();
  }
}
