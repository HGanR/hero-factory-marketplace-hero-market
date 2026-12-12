
import { archiveLimits, preflightArchive, type ArchiveEntry } from "./archive-intake-policy";
type ArchiveReader = { entries: readonly ArchiveEntry[]; stream(index:number): AsyncIterable<Uint8Array> };

function crc32(bytes: Uint8Array) {
 let crc = 0xffffffff;
 for (const byte of bytes) { crc ^= byte; for(let i=0;i<8;i++) crc=(crc>>>1)^((crc&1)?0xedb88320:0); }
 return (crc^0xffffffff)>>>0;
}
export function openFinancialZip(bytes: Uint8Array): ArchiveReader {
 if(bytes.length<22 || bytes.length>archiveLimits.totalBytes) throw new Error("Invalid ZIP size");
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const u16=(p:number)=>v.getUint16(p,true),u32=(p:number)=>v.getUint32(p,true);
 let end=-1;
 for(let p=bytes.length-22;p>=Math.max(0,bytes.length-65557);p--) {
  if(u32(p)===0x06054b50 && p+22+u16(p+20)===bytes.length){end=p;break;}
 }
 if(end<0 || u16(end+4)||u16(end+6)||u16(end+8)!==u16(end+10)) throw new Error("Unsupported ZIP directory");
 const count=u16(end+10), size=u32(end+12), start=u32(end+16);
 if(count>archiveLimits.entries || start+size!==end) throw new Error("Invalid ZIP directory bounds");
 const entries: ArchiveEntry[]=[]; const metadata:{offset:number;method:number;crc:number;flags:number;name:Uint8Array}[]=[];
 let p=start;
 for(let i=0;i<count;i++){
  if(p+46>end || u32(p)!==0x02014b50) throw new Error("Invalid central header");
  const flags=u16(p+8),method=u16(p+10),compressedBytes=u32(p+20),uncompressedBytes=u32(p+24);
  const n=u16(p+28),extra=u16(p+30),comment=u16(p+32),offset=u32(p+42);
  if(p+46+n+extra+comment>end || u16(p+34)!==0 || compressedBytes===0xffffffff || uncompressedBytes===0xffffffff || offset===0xffffffff) throw new Error("Unsupported ZIP entry");
  const name=bytes.slice(p+46,p+46+n);
  const path=new TextDecoder("utf-8",{fatal:true}).decode(name);
  const mode=u32(p+38)>>>16, type=mode&0xf000;
  const kind=type===0xa000?"symlink":path.endsWith("/")||type===0x4000?"directory":type===0||type===0x8000?"file":"other";
  entries.push({path,compressedBytes,uncompressedBytes,kind,encrypted:!!(flags&1)});
  metadata.push({offset,method,crc:u32(p+16),flags,name});
  p+=46+n+extra+comment;
 }
 if(p!==end) throw new Error("Directory length mismatch");
 const decisions=preflightArchive(entries);
 return {entries,async *stream(index:number){
  const e=entries[index],m=metadata[index];
  if(!e||!m||!decisions[index].accepted) throw new Error("Rejected ZIP entry");
  const o=m.offset;
  if(o+30>start||u32(o)!==0x04034b50||u16(o+6)!==m.flags||u16(o+8)!==m.method) throw new Error("Local header mismatch");
  if(m.flags&~0x080e) throw new Error("Unsupported ZIP flags");
  const n=u16(o+26),extra=u16(o+28),data=o+30+n+extra;
  if(data+e.compressedBytes>start||n!==m.name.length||!m.name.every((b,i)=>bytes[o+30+i]===b)) throw new Error("Local entry bounds mismatch");
  if(!(m.flags&8)&&(u32(o+14)!==m.crc||u32(o+18)!==e.compressedBytes||u32(o+22)!==e.uncompressedBytes)) throw new Error("Local size mismatch");
  const compressed=bytes.subarray(data,data+e.compressedBytes);
  let output: Uint8Array | null = null;
  if(m.method===0) output=compressed;
  else if(m.method===8){
   const reader=new Blob([Uint8Array.from(compressed)]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
   const chunks:Uint8Array[]=[];let length=0;
   try {while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>e.uncompressedBytes)throw new Error("Actual ZIP expansion exceeds declared size");chunks.push(value);}}
   finally {await reader.cancel();reader.releaseLock();}
   output=new Uint8Array(length);let pos=0;for(const chunk of chunks){output.set(chunk,pos);pos+=chunk.length;}
  }
  if(!output||output.length!==e.uncompressedBytes||crc32(output)!==m.crc) throw new Error("ZIP method, size or CRC mismatch");
  for(let p=0;p<output.length;p+=65536) yield output.subarray(p,p+65536);
 }};
}
