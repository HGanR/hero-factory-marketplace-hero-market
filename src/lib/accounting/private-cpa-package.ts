import { buildCpaSchedules } from "./private-cpa-export";
import { createCpaDownload } from "./private-cpa-download";
import type { ReviewedSnapshot } from "./private-reviewed-ledger";
const encoder=new TextEncoder();
type Entry={name:string;bytes:Uint8Array};
function crc32(bytes:Uint8Array){let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
function zip(entries:Entry[]):Blob{
 const parts:ArrayBuffer[]=[];const central:ArrayBuffer[]=[];let offset=0,centralSize=0;
 if(entries.length>100)throw new Error("Too many files");
 for(const {name,bytes} of entries){
  if(!/^[A-Za-z0-9_.\[\]\/\-]+$/.test(name)||name.includes("..")||name.startsWith("/"))throw new Error("Invalid entry");
  const n=encoder.encode(name),crc=crc32(bytes);
  if(offset+bytes.length>64*1024*1024)throw new Error("Package too large");
  const h=new Uint8Array(30+n.length),v=new DataView(h.buffer);
  v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(12,33,true);v.setUint32(14,crc,true);v.setUint32(18,bytes.length,true);v.setUint32(22,bytes.length,true);v.setUint16(26,n.length,true);h.set(n,30);
  const d=new Uint8Array(46+n.length),w=new DataView(d.buffer);
  w.setUint32(0,0x02014b50,true);w.setUint16(4,20,true);w.setUint16(6,20,true);w.setUint16(14,33,true);w.setUint32(16,crc,true);w.setUint32(20,bytes.length,true);w.setUint32(24,bytes.length,true);w.setUint16(28,n.length,true);w.setUint32(42,offset,true);d.set(n,46);
  parts.push(h.buffer,new Uint8Array(bytes).buffer);central.push(d.buffer);offset+=h.length+bytes.length;centralSize+=d.length;
 }
 const end=new ArrayBuffer(22),e=new DataView(end);e.setUint32(0,0x06054b50,true);e.setUint16(8,entries.length,true);e.setUint16(10,entries.length,true);e.setUint32(12,centralSize,true);e.setUint32(16,offset,true);
 return new Blob([...parts,...central,end],{type:"application/zip"});
}
function xml(s:string){return s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g," ").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");}
export function createWordSummary(snapshot:ReviewedSnapshot,owner:string,year:number){
 const schedules=buildCpaSchedules(snapshot,owner,year);
 const lines=["Eleanor | CPA preparer summary",...schedules.filter(s=>["Overview","Reconciliation","Annual","Preparer review"].includes(s.name)).flatMap(s=>[s.name,...s.rows.map(r=>r.join(" | "))])];
 const entries=[
 {name:"[Content_Types].xml",text:'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'},
 {name:"_rels/.rels",text:'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'},
 {name:"word/document.xml",text:'<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+lines.map(l=>'<w:p><w:r><w:t xml:space="preserve">'+xml(l)+'</w:t></w:r></w:p>').join("")+'<w:sectPr/></w:body></w:document>'}
 ];
 return new Blob([zip(entries.map(e=>({name:e.name,bytes:encoder.encode(e.text)})))],{type:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"});
}
export async function createCpaPackage(snapshot:ReviewedSnapshot,owner:string,year:number,format:"docx"|"zip",signal:AbortSignal){
 signal.throwIfAborted();
 const word=createWordSummary(snapshot,owner,year);
 if(format==="docx")return {blob:word,filename:"Eleanor-CPA-"+year+".docx"};
 const entries:Entry[]=[{name:"Eleanor-CPA-"+year+".docx",bytes:new Uint8Array(await word.arrayBuffer())}];
 for(const f of ["xlsx","pdf","csv","json"] as const){
  const {blob,filename}=await createCpaDownload(snapshot,owner,year,f,signal);
  entries.push({name:filename,bytes:new Uint8Array(await blob.arrayBuffer())});
 }
 signal.throwIfAborted();
 return {blob:zip(entries),filename:"Eleanor-CPA-"+year+".zip"};
}
