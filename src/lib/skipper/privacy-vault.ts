import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function decodeKey(raw:unknown):Buffer {
  if(typeof raw!=="string" || !/^[A-Za-z0-9+/]{43}=$/.test(raw)) throw new Error("Privacy vault unavailable");
  const k=Buffer.from(raw,"base64");
  if(k.length!==32 || k.toString("base64")!==raw) throw new Error("Privacy vault unavailable");
  return k;
}
function keyring(){
  const active=process.env.SKIPPER_VAULT_ACTIVE_KEY_ID;
  const raw=process.env.SKIPPER_VAULT_KEYS;
  if(!active || !/^[A-Za-z0-9_-]{1,64}$/.test(active) || !raw)throw new Error("Privacy vault unavailable");
  const parsed=JSON.parse(raw);
  if(!parsed || typeof parsed!=="object" || Array.isArray(parsed))throw new Error("Privacy vault unavailable");
  const keys=new Map<string,Buffer>();
  for(const [id,value] of Object.entries(parsed)){
    if(!/^[A-Za-z0-9_-]{1,64}$/.test(id))throw new Error("Privacy vault unavailable");
    keys.set(id,decodeKey(value));
  }
  if(!keys.has(active))throw new Error("Privacy vault unavailable");
  return {active,keys};
}
export function assertVaultReady(){keyring();}
function aad(owner:number,record:string,kid?:string){
  return Buffer.from(JSON.stringify(kid===undefined?["skipper-vault-v1",owner,record]:["skipper-vault-v2",owner,record,kid]));
}
export function sealPrivatePackage(value:unknown,owner:number,record:string):string{
  const {active,keys}=keyring();
  const iv=randomBytes(12);
  const cipher=createCipheriv("aes-256-gcm",keys.get(active)!,iv);
  cipher.setAAD(aad(owner,record,active));
  const data=Buffer.concat([cipher.update(JSON.stringify(value),"utf8"),cipher.final()]);
  return JSON.stringify({vault:2,kid:active,iv:iv.toString("base64"),tag:cipher.getAuthTag().toString("base64"),data:data.toString("base64")});
}
export function openPrivatePackage(payload:string,owner:number,record:string){
  const envelope=JSON.parse(payload);
  let k:Buffer;let binding:Buffer;
  if(envelope.vault===1){
    k=decodeKey(process.env.SKIPPER_VAULT_KEY);binding=aad(owner,record);
  }else if(envelope.vault===2 && typeof envelope.kid==="string"){
    const found=keyring().keys.get(envelope.kid);
    if(!found)throw new Error("Privacy vault key unavailable");
    k=found;binding=aad(owner,record,envelope.kid);
  }else throw new Error("Unencrypted package requires controlled migration");
  const iv=Buffer.from(envelope.iv,"base64"),tag=Buffer.from(envelope.tag,"base64");
  if(iv.length!==12 || tag.length!==16)throw new Error("Invalid vault envelope");
  const decipher=createDecipheriv("aes-256-gcm",k,iv,{authTagLength:16});
  decipher.setAAD(binding);decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.data,"base64")),decipher.final()]).toString("utf8"));
}
