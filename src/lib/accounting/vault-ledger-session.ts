import {verifiedVaultOwner} from "@/components/financial-readiness/encryptedPersistence";
import {loadLedger,saveLedger} from "./ledger-storage";
import {reviseLedger} from "./encrypted-ledger";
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
 save(source:SourceTransaction,allocations:EntityAllocation[]){
 const operation=queue.then(async()=>{await verify();const current=await loadLedger(owner,key);const next=reviseLedger(current.snapshot,source,allocations);await verify();const revision=await saveLedger(owner,key,next,current.revision);await verify();return revision;});
 queue=operation.catch(()=>undefined);return operation;
 }
 };
}
export type VaultLedgerSession=Awaited<ReturnType<typeof createVaultLedgerSession>>;
