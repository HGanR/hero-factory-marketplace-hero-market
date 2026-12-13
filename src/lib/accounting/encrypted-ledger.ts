import { validateAllocations, type SourceTransaction, type EntityAllocation } from "./entity-allocations";
export type LedgerRecord={source:SourceTransaction;allocations:EntityAllocation[];revision:number;reviewedAt:string};
export type StatementAudit={documentId:string;accountId:string;currency:string;openingBalanceCents:number;closingBalanceCents:number;depositsCents:number;withdrawalsCents:number;transactionIds:string[];reviewedAt:string;memberAttested:true};
export type LedgerSnapshot={version:1;records:LedgerRecord[];statementAudits?:StatementAudit[]};
export type LedgerEnvelope={version:1;iv:number[];ciphertext:number[]};
const encoder=new TextEncoder();
const aad=(scope:string)=>encoder.encode(JSON.stringify(["financial-ledger",1,scope]));
export function reviseLedger(snapshot:LedgerSnapshot,source:SourceTransaction,allocations:EntityAllocation[]):LedgerSnapshot{
 const errors=validateAllocations(source,allocations);
 if(errors.length)throw new Error(errors.join("; "));
 const prior=snapshot.records.find(r=>r.source.id===source.id);
 if(prior && (Object.keys(prior.source) as (keyof SourceTransaction)[]).some(k=>prior.source[k]!==source[k]))throw new Error("Original source transaction cannot be modified");
 if(snapshot.records.some(r=>r.source.id!==source.id&&r.source.accountId===source.accountId&&r.source.sourceDocumentId===source.sourceDocumentId&&r.source.sourceRow===source.sourceRow))throw new Error("Duplicate source transaction");
 const record={source:structuredClone(source),allocations:structuredClone(allocations),revision:(prior?.revision??0)+1,reviewedAt:new Date().toISOString()};
 return {...snapshot,version:1,records:[...snapshot.records.filter(r=>r.source.id!==source.id),record]};
}
export async function encryptLedger(snapshot:LedgerSnapshot,key:CryptoKey,scope:string):Promise<LedgerEnvelope>{
 if(!scope.trim())throw new Error("Ledger owner scope required");
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const ciphertext=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad(scope)},key,encoder.encode(JSON.stringify(snapshot)));
 return {version:1,iv:Array.from(iv),ciphertext:Array.from(new Uint8Array(ciphertext))};
}
export async function decryptLedger(envelope:LedgerEnvelope,key:CryptoKey,scope:string):Promise<LedgerSnapshot>{
 if(!scope.trim()||envelope.version!==1||envelope.iv.length!==12)throw new Error("Invalid ledger envelope");
 const plaintext=await crypto.subtle.decrypt({name:"AES-GCM",iv:Uint8Array.from(envelope.iv),additionalData:aad(scope)},key,Uint8Array.from(envelope.ciphertext));
 const snapshot=JSON.parse(new TextDecoder().decode(plaintext)) as LedgerSnapshot;
 if(snapshot.version!==1||!Array.isArray(snapshot.records))throw new Error("Invalid ledger snapshot");
 const ids=new Set<string>();
 for(const record of snapshot.records){
  if(ids.has(record.source.id)||validateAllocations(record.source,record.allocations).length||!Number.isSafeInteger(record.revision)||record.revision<1)throw new Error("Invalid ledger record");
  ids.add(record.source.id);
 }
 return snapshot;
}
