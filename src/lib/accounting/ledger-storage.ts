import {encryptLedger,decryptLedger,type LedgerEnvelope,type LedgerSnapshot} from "./encrypted-ledger";
type Stored={scope:string;revision:number;envelope:LedgerEnvelope};
function openDb():Promise<IDBDatabase>{return new Promise((resolve,reject)=>{const request=indexedDB.open("financial-ledger-isolated-v1",1);request.onupgradeneeded=()=>request.result.createObjectStore("ledgers",{keyPath:"scope"});request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);request.onblocked=()=>reject(new Error("Ledger database blocked"));});}
export async function loadLedger(scope:string,key:CryptoKey):Promise<{snapshot:LedgerSnapshot;revision:number}>{
 if(!scope.trim())throw new Error("Owner scope required");
 const db=await openDb();
 try{
 const stored=await new Promise<Stored|undefined>((resolve,reject)=>{const request=db.transaction("ledgers","readonly").objectStore("ledgers").get(scope);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
 return stored?{snapshot:await decryptLedger(stored.envelope,key,scope),revision:stored.revision}:{snapshot:{version:1,records:[]},revision:0};
 }finally{db.close();}
}
export async function saveLedger(scope:string,key:CryptoKey,snapshot:LedgerSnapshot,expectedRevision:number,signal?:AbortSignal):Promise<number>{
 if(!scope.trim()||!Number.isSafeInteger(expectedRevision)||expectedRevision<0||expectedRevision>=Number.MAX_SAFE_INTEGER)throw new Error("Invalid ledger scope or revision");
 if(signal?.aborted)throw new Error("Vault locked");
 const readDb=await openDb();
 let prior:Stored|undefined;
 try{prior=await new Promise<Stored|undefined>((resolve,reject)=>{const request=readDb.transaction("ledgers","readonly").objectStore("ledgers").get(scope);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});}finally{readDb.close();}
 if((prior?.revision??0)!==expectedRevision)throw new Error("Ledger revision conflict");
 if(prior)await decryptLedger(prior.envelope,key,scope);
 const envelope=await encryptLedger(snapshot,key,scope);
 await decryptLedger(envelope,key,scope);
 const db=await openDb();
 try{return await new Promise<number>((resolve,reject)=>{
 const tx=db.transaction("ledgers","readwrite"),store=tx.objectStore("ledgers"),request=store.get(scope);
 let conflict=false;
 const abort=()=>{try{tx.abort();}catch{/* transaction already completed */}};
 signal?.addEventListener("abort",abort,{once:true});
 if(signal?.aborted)abort();
 request.onsuccess=()=>{const current=request.result as Stored|undefined;if(signal?.aborted||(current?.revision??0)!==expectedRevision||JSON.stringify(current)!==JSON.stringify(prior)){conflict=true;tx.abort();return;}store.put({scope,revision:expectedRevision+1,envelope} satisfies Stored);};
 tx.oncomplete=()=>{signal?.removeEventListener("abort",abort);resolve(expectedRevision+1);};
 tx.onabort=()=>{signal?.removeEventListener("abort",abort);reject(new Error(conflict?"Ledger changed in another session; reload before saving":"Ledger transaction aborted"));};
 tx.onerror=()=>reject(tx.error);
 });}finally{db.close();}
}
