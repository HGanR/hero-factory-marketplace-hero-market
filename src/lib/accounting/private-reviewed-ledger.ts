import { sealFinancialRecord, openFinancialRecord, type VaultEnvelope } from "./private-vault-crypto";
import { reconcileScopedStatement, type ScopedStatement } from "./private-entity-reporting";
import { summarizeReviewedTransactions } from "./private-transaction-review";

export type ReviewedSnapshot = {statement:ScopedStatement; openingCents:number; closingCents:number; currency:string};
function validate(snapshot:ReviewedSnapshot,owner:string){
  const {statement,openingCents,closingCents,currency}=snapshot;
  if(statement.scope.owner!==owner || !/^[A-Z]{3}$/.test(currency) || !statement.rows.length || statement.rows.length>50000)throw new Error("Invalid snapshot");
  const summary=summarizeReviewedTransactions(statement.rows);
  if(!summary.complete || !summary.included || !reconcileScopedStatement(statement,statement.scope,openingCents,closingCents).balanced)throw new Error("Review incomplete");
}
async function verify(owner:string,signal:AbortSignal){
  signal.throwIfAborted();
  const r=await fetch("/api/financial-readiness/vault-session",{credentials:"same-origin",cache:"no-store",signal});
  if(!r.ok || (await r.json()).owner!==owner)throw new Error("Session mismatch");
  signal.throwIfAborted();
}
async function db(){
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open("private-reviewed-ledger-v1",1);
    req.onupgradeneeded=()=>req.result.createObjectStore("snapshots",{keyPath:["owner","id"]});
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
}
type RecordRow={owner:string;id:string;envelope:VaultEnvelope};
async function transact<T>(mode:IDBTransactionMode,signal:AbortSignal,run:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
  const database=await db();
  try{
    signal.throwIfAborted();
    return await new Promise<T>((resolve,reject)=>{
      const tx=database.transaction("snapshots",mode);
      const abort=()=>{try{tx.abort();}catch{}};
      const cleanup=()=>signal.removeEventListener("abort",abort);
      signal.addEventListener("abort",abort,{once:true});
      tx.onabort=()=>{cleanup();reject(tx.error??new Error("Aborted"));};
      tx.onerror=()=>{cleanup();reject(tx.error);};
      try{
        const request=run(tx.objectStore("snapshots"));
        tx.oncomplete=()=>{cleanup();resolve(request.result);};
        if(signal.aborted)abort();
      }catch(e){cleanup();abort();reject(e);}
    });
  }finally{database.close();}
}
export async function saveReviewedSnapshot(owner:string,passphrase:string,snapshot:ReviewedSnapshot,signal:AbortSignal){
  await verify(owner,signal);
  const copy=structuredClone(snapshot);validate(copy,owner);
  if(new TextEncoder().encode(JSON.stringify(copy)).byteLength>4*1024*1024)throw new Error("Snapshot exceeds limit");
  const id=crypto.randomUUID();
  const envelope=await sealFinancialRecord(copy,passphrase,owner,"reviewed-ledger:"+id);
  await verify(owner,signal);
  await transact("readwrite",signal,store=>store.add({owner,id,envelope} satisfies RecordRow));
  return id;
}
export async function readReviewedSnapshot(owner:string,passphrase:string,id:string,signal:AbortSignal){
  await verify(owner,signal);
  const row=await transact("readonly",signal,store=>store.get([owner,id])) as RecordRow|undefined;
  if(!row || row.owner!==owner || row.id!==id)throw new Error("Snapshot unavailable");
  const snapshot=await openFinancialRecord(row.envelope,passphrase,owner,"reviewed-ledger:"+id) as ReviewedSnapshot;
  validate(snapshot,owner);await verify(owner,signal);return snapshot;
}
