import type { ReviewedSnapshot } from "./private-reviewed-ledger";
import { categories, summarizeCalendarPeriods, summarizeReviewedTransactions } from "./private-transaction-review";
import { reconcileScopedStatement } from "./private-entity-reporting";
type Cell=string|number;
export type Schedule={name:string;rows:Cell[][]};
export function buildCpaSchedules(snapshot:ReviewedSnapshot,owner:string,year:number):Schedule[]{
 const {statement,openingCents,closingCents,currency}=snapshot;
 const {scope,rows,rejectedCount}=statement;
 if(scope.owner!==owner||!["USD","EUR","GBP","CAD","AUD"].includes(currency))throw new Error("Invalid scope or currency");
 const summary=summarizeReviewedTransactions(rows);
 const reconciliation=reconcileScopedStatement(statement,scope,openingCents,closingCents);
 if(!summary.complete||!summary.included||!reconciliation.balanced)throw new Error("Incomplete review");
 const periods=summarizeCalendarPeriods(rows,year);
 const selected=rows.filter(r=>r.date.slice(0,4)===String(year));
 const schedules:Schedule[]=[
 {name:"Overview",rows:[["Field","Value"],["Entity",scope.entityId],["Account",scope.accountId],["Source document",scope.documentId],["Calendar year",year],["Currency",currency],["Scope","Single statement only"],["Outside year rows",periods.outsideYear],["Status","Preparer review required; not a tax return"]]},
 {name:"Transactions",rows:[["Source row","Date","Description","Signed amount (minor units)","Classification","Disposition"],...selected.map(r=>[r.row,r.date,r.description,r.cents,r.category??"",r.possibleDuplicate&&r.duplicateDisposition==="exclude"?"Excluded duplicate":"Included"])]},
 {name:"Reconciliation",rows:[["Field","Minor units"],["Opening",openingCents],["Movement",reconciliation.movementCents],["Expected closing",reconciliation.expectedClosingCents],["Actual closing",closingCents],["Difference",reconciliation.differenceCents],["Scope","Entire source statement, not necessarily selected year"]]},
 {name:"Preparer review",rows:[["Review item"],["Confirm legal entity and tax classification"],["Confirm statement completeness and source balances"],["Review transfers, loan principal and interest, asset basis and depreciation"],["Determine information-return obligations and collect verified payee details"],["Not an IRS IRIS upload file; no filing performed"]]}
 ];
 for(const [name,entries] of [["Annual",[{label:String(year),...periods.annual}]],["Quarterly",periods.quarterly.map(p=>({label:"Q"+p.quarter,...p}))],["Monthly",periods.monthly.map(p=>({label:String(p.month),...p}))]] as const){
 schedules.push({name,rows:[["Period","Classification","Inflows (minor units)","Outflows (minor units)"],...entries.flatMap(p=>categories.map(c=>[p.label,c,p.totals[c].inflowCents,p.totals[c].outflowCents]))]});
 }
 return schedules;
}
export function scheduleCsv(schedule:Schedule):string{
 return schedule.rows.map(row=>row.map(cell=>{
 if(typeof cell==="number"){if(!Number.isSafeInteger(cell))throw new Error("Invalid numeric cell");return String(cell);}
 const safe=/^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/u.test(cell)?"'"+cell:cell;
 return '"'+safe.replace(/"/g,'""')+'"';
 }).join(",")).join("\r\n");
}
