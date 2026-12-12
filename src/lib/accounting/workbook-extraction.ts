import * as XLSX from "xlsx";
import type { SourceTransaction } from "./entity-allocations";
import { extractStatementCsv } from "./statement-csv";
type Mapping = Parameters<typeof extractStatementCsv>[2];
export function extractWorkbook(bytes: Uint8Array, source: {documentId:string;accountId:string;currency:string}, mapping: Mapping) {
 const book = XLSX.read(bytes, {type:"array",cellFormula:true,cellDates:false});
 const records: SourceTransaction[] = [];
 const review: {sheet:string;row:number;reason:string}[] = [];
 for (const sheet of book.SheetNames) {
  const ws = book.Sheets[sheet];
  if (!ws["!ref"]) { review.push({sheet,row:0,reason:"Empty sheet"}); continue; }
  const range = XLSX.utils.decode_range(ws["!ref"]);
  if (range.e.r-range.s.r > 100000 || range.e.c-range.s.c > 256) throw new Error("Worksheet dimensions exceed limit");
  const headers = Array.from({length:range.e.c-range.s.c+1},(_,i)=>String(ws[XLSX.utils.encode_cell({r:range.s.r,c:range.s.c+i})]?.v??"").trim());
  const cols = [mapping.date,mapping.description,mapping.amount].map(name=>headers.indexOf(name));
  if (cols.some((c,i)=>c<0 || headers.lastIndexOf([mapping.date,mapping.description,mapping.amount][i])!==c) || new Set(cols).size!==3) { review.push({sheet,row:range.s.r+1,reason:"Missing or ambiguous columns"}); continue; }
  const quote=(s:string)=>'"'+s.replace(/"/g,'""')+'"';
  for(let row=range.s.r+1;row<=range.e.r;row++){
   const cells=cols.map(c=>ws[XLSX.utils.encode_cell({r:row,c:range.s.c+c})]);
   if(cells.every(c=>!c)) continue;
   if(cells.some(c=>!c || c.f || c.t==="e")) {review.push({sheet,row:row+1,reason:"Missing cell, formula or error requires review"});continue;}
   const values=cells.map(c=>String(c.v??""));
   const parsed=extractStatementCsv("Date,Description,Amount\n"+values.map(quote).join(","),source,{date:"Date",description:"Description",amount:"Amount",positiveMeans:mapping.positiveMeans});
   for(const rec of parsed.records){const key=JSON.stringify([sheet,row+1]);records.push({...rec,id:source.documentId+":"+key,sourceRow:key});}
   for(const issue of parsed.review) review.push({sheet,row:row+1,reason:issue.reason});
  }
 }
 return {records,review};
}
