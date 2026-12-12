export type ImageOcrEvidence={text:string;confidence:number|null;status:"review_required";engine:string};
type Detector={detect(image:ImageBitmap):Promise<Array<{rawValue:string}>>};
type DetectorConstructor=new()=>Detector;
export async function recognizeFinancialImage(bytes:Uint8Array,mime:string):Promise<ImageOcrEvidence>{
 if(!["image/png","image/jpeg","image/webp","image/gif","image/bmp"].includes(mime)||!bytes.length||bytes.length>50*1024*1024)throw new Error("Unsupported image or size");
 const NativeDetector=(globalThis as unknown as {TextDetector?:DetectorConstructor}).TextDetector;
 if(!NativeDetector||typeof createImageBitmap!=="function")throw new Error("Local OCR unavailable in this browser");
 const bitmap=await createImageBitmap(new Blob([Uint8Array.from(bytes)],{type:mime}));
 try{
 if(bitmap.width*bitmap.height>24000000)throw new Error("Image pixel limit exceeded");
 const blocks=await new NativeDetector().detect(bitmap);
 const text=blocks.map(b=>b.rawValue).join("\n");
 if(!text.trim())throw new Error("No readable text recognized");
 return {text,confidence:null,status:"review_required",engine:"browser-native-text-detector"};
 }finally{bitmap.close();}
}
