"use client";
import {useState} from "react";
import {reconcileStatement} from "@/lib/accounting/statement-reconciliation";
import type {SourceTransaction} from "@/lib/accounting/entity-allocations";
function cents(s:string){if(!/^-?\d+(\.\d{1,2})?$/.test(s))return NaN;const negative=s.startsWith("-");const [w,f=""]=s.replace(/^-/,"").split(".");return (negative?-1:1)*(Number(w)*100+Number(f.padEnd(2,"0")));}
function money(n:number){return Number.isSafeInteger(n)?(n/100).toFixed(2):"—";}
export function StatementBalanceReview({rows}:{rows:SourceTransaction[]}){
 const [opening,setOpening]=useState("");const [closing,setClosing]=useState("");
 const [verified,setVerified]=useState(false);
 const result=reconcileStatement({accountId:rows[0].accountId,currency:rows[0].currency,openingBalanceCents:cents(opening),closingBalanceCents:cents(closing)},rows);
 return <div className="space-y-3 rounded-lg border border-cyan-800 p-3">
 <p className="break-all text-xs">Document: {rows[0].sourceDocumentId}</p>
 <p>{rows[0].accountId} · {rows.length} candidate rows · {rows[0].currency}</p>
 <div className="grid gap-3 sm:grid-cols-2"><label>Opening balance<input className="block w-full rounded border bg-slate-950 p-2" inputMode="decimal" value={opening} onChange={e=>{setOpening(e.target.value);setVerified(false);}}/></label><label>Actual closing balance<input className="block w-full rounded border bg-slate-950 p-2" inputMode="decimal" value={closing} onChange={e=>{setClosing(e.target.value);setVerified(false);}}/></label></div>
 <p>Deposits: {money(result.depositsCents)} · Withdrawals: {money(result.withdrawalsCents)}</p><p>Calculated closing: {money(result.calculatedClosingCents)} · Difference: {money(result.differenceCents)}</p>
 <label className="flex gap-2"><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/>I compared every transaction and both balances against the original complete statement.</label>
 <p role="status">{result.reconciled&&verified?"Balance check passed (member attested; not saved).":"Balance review incomplete."}</p>
 {opening&&closing&&result.errors.map((e,i)=><p key={i} className="text-amber-200">{e}</p>)}
 <p className="text-xs text-amber-200">Matching balances alone do not establish completeness. Ledger saving remains disabled.</p>
 </div>;
}
