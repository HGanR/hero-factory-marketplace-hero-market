import { buildCpaSchedules, scheduleCsv } from "./private-cpa-export";
import type { ReviewedSnapshot } from "./private-reviewed-ledger";
export type CpaFormat="xlsx"|"pdf"|"csv"|"json";
export async function createCpaDownload(snapshot:ReviewedSnapshot,owner:string,year:number,format:CpaFormat,signal:AbortSignal){
 signal.throwIfAborted();
 const schedules=buildCpaSchedules(snapshot,owner,year);
 let blob:Blob;
 if(format==="xlsx"){
   const XLSX=await import("xlsx");
   const book=XLSX.utils.book_new();
   for(const schedule of schedules){
     const sheet=XLSX.utils.aoa_to_sheet(schedule.rows);
     XLSX.utils.book_append_sheet(book,sheet,schedule.name);
   }
   blob=new Blob([XLSX.write(book,{bookType:"xlsx",type:"array"})],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
 }else if(format==="pdf"){
   const {jsPDF}=await import("jspdf");
   const doc=new jsPDF();
   let y=18;
   const line=(value:string)=>{
     const lines=doc.splitTextToSize(value.replace(/[\u0000-\u001f\u007f]/g," "),180) as string[];
     for(const part of lines){if(y>280){doc.addPage();y=18;}doc.text(part,15,y);y+=5;}
   };
   doc.setFontSize(14);line("Eleanor | CPA statement summary");doc.setFontSize(10);
   line("Summary only. Use the workbook for detailed transactions. Standard PDF font may not reproduce all scripts.");
   for(const schedule of schedules.filter(s=>["Overview","Reconciliation","Annual","Preparer review"].includes(s.name))){
     y+=4;line(schedule.name);
     for(const row of schedule.rows)line(row.join(" | "));
   }
   blob=doc.output("blob");
 }else if(format==="csv"){
   const ledger=schedules.find(s=>s.name==="Transactions");
   if(!ledger)throw new Error("Missing ledger");
   const {scope}=snapshot.statement;
   blob=new Blob(["\uFEFF",scheduleCsv({name:ledger.name,rows:ledger.rows.map((r,i)=>i===0?["Entity","Account","Currency","Source document",...r]:[scope.entityId,scope.accountId,snapshot.currency,scope.documentId,...r])})],{type:"text/csv;charset=utf-8"});
 }else if(format==="json"){
   blob=new Blob([JSON.stringify({version:1,year,schedules},null,2)],{type:"application/json"});
 }else throw new Error("Unsupported format");
 signal.throwIfAborted();
 return {blob,filename:"Eleanor-CPA-"+year+"."+format};
}
