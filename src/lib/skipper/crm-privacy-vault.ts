import "server-only";
import { createHmac } from "node:crypto";
import { sealPrivatePackage, openPrivatePackage } from "./privacy-vault";

function searchKey(){
  const raw=process.env.SKIPPER_CRM_SEARCH_KEY;
  if(!raw || !/^[A-Za-z0-9+/]{43}=$/.test(raw))throw new Error("CRM privacy vault unavailable");
  const key=Buffer.from(raw,"base64");
  if(key.length!==32||key.toString("base64")!==raw)throw new Error("CRM privacy vault unavailable");
  return key;
}
function normalizeName(value:string){
  const normalized=value.normalize("NFKC").trim().replace(/\s+/gu," ").toLowerCase();
  if(!normalized||normalized.length>240)throw new Error("Invalid client name");
  return normalized;
}
export function clientNameIndex(ownerId:number,name:string){
  if(!Number.isSafeInteger(ownerId)||ownerId<=0)throw new Error("Invalid owner");
  return createHmac("sha256",searchKey()).update(JSON.stringify(["crm-name-v1",ownerId,normalizeName(name)])).digest("hex");
}
export function sealClientRecord(ownerId:number,clientId:string,record:Record<string,unknown>){
  return sealPrivatePackage(record,ownerId,"crm-client:"+clientId);
}
export function openClientRecord(ownerId:number,clientId:string,payload:string){
  return openPrivatePackage(payload,ownerId,"crm-client:"+clientId);
}
// Storage migration and authenticated CRM readers must be implemented before use.
// Blind indexes disclose equality within an owner's records, not plaintext names.
