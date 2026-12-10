import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// Dedicated key, never reuse JWT or wallet secrets. Provision outside source control.
function key(): Buffer {
  const raw = process.env.SKIPPER_VAULT_KEY;
  if (!raw || !/^[A-Za-z0-9+/]{43}=$/.test(raw)) throw new Error("Privacy vault unavailable");
  const k = Buffer.from(raw,"base64");
  if (k.length !== 32 || k.toString("base64") !== raw) throw new Error("Privacy vault unavailable");
  return k;
}
export function assertVaultReady() { key(); }
function aad(owner:number, record:string) {
  return Buffer.from(JSON.stringify(["skipper-vault-v1",owner,record]));
}
export function sealPrivatePackage(value:unknown,owner:number,record:string):string {
  const iv=randomBytes(12);
  const cipher=createCipheriv("aes-256-gcm",key(),iv);
  cipher.setAAD(aad(owner,record));
  const data=Buffer.concat([cipher.update(JSON.stringify(value),"utf8"),cipher.final()]);
  return JSON.stringify({vault:1,iv:iv.toString("base64"),tag:cipher.getAuthTag().toString("base64"),data:data.toString("base64")});
}
export function openPrivatePackage(payload:string,owner:number,record:string) {
  const envelope=JSON.parse(payload);
  if(envelope.vault!==1) throw new Error("Unencrypted package requires controlled migration");
  const decipher=createDecipheriv("aes-256-gcm",key(),Buffer.from(envelope.iv,"base64"));
  decipher.setAAD(aad(owner,record));
  decipher.setAuthTag(Buffer.from(envelope.tag,"base64"));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.data,"base64")),decipher.final()]).toString("utf8"));
}
