import { createHash } from "node:crypto";
import { archiveLimits, preflightArchive, type ArchiveEntry } from "./archive-intake-policy";
import { extractFinancialDocument } from "./document-extraction";
type Input = Parameters<typeof extractFinancialDocument>[0];
export type ArchiveReader = { entries: readonly ArchiveEntry[]; stream(index:number): AsyncIterable<Uint8Array> };
type Result = Awaited<ReturnType<typeof extractFinancialDocument>>;
/** Reader must validate ZIP headers, CRC and entry types before exposing entries.
 * Persist each outcome via onResult before advancing; no implicit ledger posting.
 */
export async function processFinancialArchive(reader:ArchiveReader, resolveSource:(path:string,sha256:string)=>Promise<Omit<Input,"name"|"bytes"> | null>, onResult:(outcome:{path:string;sha256?:string;status:string;reason?:string;result?:Result})=>Promise<void>) {
 const decisions=preflightArchive(reader.entries);
 const hashes=new Set<string>();
 let total=0;
 for(let i=0;i<decisions.length;i++){
  const decision=decisions[i], entry=reader.entries[i];
  if(!decision.accepted){await onResult({path:decision.path,status:"rejected",reason:decision.reason});continue;}
  let outcome: Parameters<typeof onResult>[0];
  try {
   const chunks:Uint8Array[]=[];let size=0;
   for await(const chunk of reader.stream(i)){
    size+=chunk.byteLength;total+=chunk.byteLength;
    if(size>entry.uncompressedBytes || size>archiveLimits.entryBytes || total>archiveLimits.totalBytes || size>Math.max(1,entry.compressedBytes)*archiveLimits.expansionRatio) throw new Error("Actual decompression limit exceeded");
    chunks.push(Uint8Array.from(chunk));
   }
   if(size!==entry.uncompressedBytes) throw new Error("Archive entry size mismatch");
   const bytes=Buffer.concat(chunks);
   const sha256=createHash("sha256").update(bytes).digest("hex");
   if(hashes.has(sha256)) outcome={path:decision.path,sha256,status:"duplicate",reason:"Identical document in archive"};
   else {
    const source=await resolveSource(decision.path,sha256);
    if(!source) outcome={path:decision.path,sha256,status:"review_required",reason:"Account or document mapping required"};
    else {const result=await extractFinancialDocument({...source,name:decision.path,bytes});outcome={path:decision.path,sha256,status:result.status,result};}
    hashes.add(sha256);
   }
  } catch(error){outcome={path:decision.path,status:"failed",reason:error instanceof Error?error.message:"Entry processing failed"};}
  await onResult(outcome);
  if(total>archiveLimits.totalBytes) throw new Error("Archive byte budget exhausted");
 }
}
