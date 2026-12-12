import {recognizePortableImage} from "./portable-ocr";
export async function recognizeLocalFinancialImage(bytes:Uint8Array,mime:string){
 if(typeof window==="undefined")throw new Error("Browser OCR required");
 const {createWorker}=await import("tesseract.js");
 const base=new URL("/financial-ocr/",window.location.origin).href;
 return recognizePortableImage(bytes,mime,()=>createWorker("eng",1,{
 workerPath:base+"worker.min.js",
 corePath:base,
 langPath:base,
 workerBlobURL:false,
 gzip:true,
 cacheMethod:"none"
 }));
}
