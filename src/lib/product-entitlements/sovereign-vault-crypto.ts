import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function key(): Buffer {
 const raw=process.env.SOVEREIGN_VAULT_KEY;
 if(!raw || !/^[0-9a-fA-F]{64}$/.test(raw)) throw new Error("Sovereign vault key unavailable");
 return Buffer.from(raw,"hex");
}
function aad(userId:number,id:string):Buffer {
 return Buffer.from(JSON.stringify(["sovereign-identification",1,userId,id]),"utf8");
}
export function encryptSovereignProject(userId:number,id:string,project:unknown):string {
 const iv=randomBytes(12);
 const cipher=createCipheriv("aes-256-gcm",key(),iv);
 cipher.setAAD(aad(userId,id));
 const ciphertext=Buffer.concat([cipher.update(JSON.stringify(project),"utf8"),cipher.final()]);
 return JSON.stringify({v:1,iv:iv.toString("base64"),tag:cipher.getAuthTag().toString("base64"),data:ciphertext.toString("base64")});
}
export function decryptSovereignProject(userId:number,id:string,stored:string):unknown {
 const envelope=JSON.parse(stored);
 if(envelope.v!==1)throw new Error("Unsupported vault version");
 const iv=Buffer.from(envelope.iv,"base64"),tag=Buffer.from(envelope.tag,"base64");
 if(iv.length!==12||tag.length!==16)throw new Error("Invalid vault envelope");
 const decipher=createDecipheriv("aes-256-gcm",key(),iv,{authTagLength:16});
 decipher.setAAD(aad(userId,id));decipher.setAuthTag(tag);
 return JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.data,"base64")),decipher.final()]).toString("utf8"));
}
