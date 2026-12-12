import type {ImageOcrEvidence} from "./image-ocr";
export interface LocalOcrWorker {
 recognize(image:Blob):Promise<{data:{text:string;confidence:number}}>;
 terminate():Promise<unknown>;
}
export type LocalOcrFactory=()=>Promise<LocalOcrWorker>;
export async function recognizePortableImage(bytes:Uint8Array,mime:string,createWorker:LocalOcrFactory):Promise<ImageOcrEvidence>{
 if(!["image/png","image/jpeg","image/webp","image/bmp"].includes(mime)||!bytes.length||bytes.length>50*1024*1024)throw new Error("Unsupported image or size");
 const blob=new Blob([Uint8Array.from(bytes)],{type:mime});
 const bitmap=await createImageBitmap(blob);
 try{if(bitmap.width*bitmap.height>24000000)throw new Error("Image pixel limit exceeded");}finally{bitmap.close();}
 const worker=await createWorker();
 try{
 const {data}=await worker.recognize(blob);
 if(typeof data.text!=="string"||!data.text.trim())throw new Error("No readable text recognized");
 return {text:data.text,confidence:Number.isFinite(data.confidence)&&data.confidence>=0&&data.confidence<=100?data.confidence:null,status:"review_required",engine:"local-portable-ocr"};
 }finally{await worker.terminate();}
}
