import {verifiedVaultOwner} from "@/components/financial-readiness/encryptedPersistence";
import {loadLedger,saveLedger} from "./ledger-storage";
import {reconcileStatement,type StatementPeriod} from "./statement-reconciliation";
import {reviseLedger,validateEntityProfile,type EntityProfile} from "./encrypted-ledger";
import type {SourceTransaction,EntityAllocation} from "./entity-allocations";
export async function createVaultLedgerSession(owner:string,passphrase:string,signal:AbortSignal){
 async function verify(){if(signal.aborted||await verifiedVaultOwner()!==owner||signal.aborted)throw new Error("Vault session expired");}
 await verify();
 const material=await crypto.subtle.importKey("raw",new TextEncoder().encode(passphrase),"PBKDF2",false,["deriveKey"]);
 const key=await crypto.subtle.deriveKey({name:"PBKDF2",salt:new TextEncoder().encode(JSON.stringify(["financial-ledger-key-v1",owner])),iterations:600000,hash:"SHA-256"},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
 await verify();
 let queue:Promise<unknown>=Promise.resolve();
 return {
 async load(){await verify();const result=await loadLedger(owner,key);await verify();return result;},
 saveEntity(profile:EntityProfile){
 const p=structuredClone(profile);
 const operation=queue.then(async()=>{await verify();validateEntityProfile(p);const current=await loadLedger(owner,key);const entities=current.snapshot.entities??[];const next={...current.snapshot,entities:[...entities.filter(e=>e.id!==p.id),p]};await verify();return saveLedger(owner,key,next,current.revision,signal);});
 queue=operation.catch(()=>undefined);return operation;
 },
 saveStatement(period:StatementPeriod,entries:{source:SourceTransaction;allocations:EntityAllocation[]}[],verified:boolean){
 const batch=structuredClone(entries), statement=structuredClone(period);
 const operation=queue.then(async()=>{await verify();if(!verified||!batch.length||new Set(batch.map(e=>e.source.sourceDocumentId)).size!==1||!reconcileStatement(statement,batch.map(e=>e.source)).reconciled)throw new Error("Verified reconciled single statement required");const current=await loadLedger(owner,key);let next=current.snapshot;for(const entry of batch)next=reviseLedger(next,entry.source,entry.allocations);const documentId=batch[0].source.sourceDocumentId; if(current.snapshot.records.some(r=>r.source.sourceDocumentId===documentId))throw new Error("Statement already posted"); const totals=reconcileStatement(statement,batch.map(e=>e.source)); next={...next,statementAudits:[...(next.statementAudits??[]),{...statement,documentId,depositsCents:totals.depositsCents,withdrawalsCents:totals.withdrawalsCents,transactionIds:batch.map(e=>e.source.id),reviewedAt:new Date().toISOString(),memberAttested:true}]};await verify();return saveLedger(owner,key,next,current.revision,signal);});
 queue=operation.catch(()=>undefined);return operation;
 },
 save(source:SourceTransaction,allocations:EntityAllocation[]){
 const operation=Promise.reject(new Error("Individual posting disabled; reconciled statement required"));
 queue=operation.catch(()=>undefined);return operation;
 }
 };
}
export type VaultLedgerSession=Awaited<ReturnType<typeof createVaultLedgerSession>>;
