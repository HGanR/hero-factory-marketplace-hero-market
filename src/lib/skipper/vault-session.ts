import "server-only";
import { createHmac, createHash, timingSafeEqual, randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

export const VAULT_COOKIE="__Host-skipper-vault";
export const VAULT_TTL_SECONDS=900;
function key(){
  const raw=process.env.SKIPPER_VAULT_SESSION_KEY??"";
  const bytes=Buffer.from(raw,"base64");
  if(bytes.length!==32||bytes.toString("base64")!==raw)throw new Error("Vault session unavailable");
  return bytes;
}
function binding(req:NextRequest){
  const admin=req.cookies.get("admin-token")?.value??"";
  const auth=req.cookies.get("auth-token")?.value??"";
  if(!admin&&!auth)throw new Error("Authentication required");
  return createHash("sha256").update(JSON.stringify([admin,auth])).digest("hex");
}
function sign(body:string){return createHmac("sha256",key()).update(body).digest("base64url");}
export function issueVaultSession(req:NextRequest,userId:number){
  if(!Number.isSafeInteger(userId)||userId<=0)throw new Error("Invalid principal");
  const body=Buffer.from(JSON.stringify({v:1,userId,binding:binding(req),exp:Math.floor(Date.now()/1000)+VAULT_TTL_SECONDS,jti:randomUUID()})).toString("base64url");
  return body+"."+sign(body);
}
export function verifyVaultSession(req:NextRequest,userId:number):boolean{
  try{
    const token=req.cookies.get(VAULT_COOKIE)?.value??"";
    if(token.length>2048)return false;
    const parts=token.split(".");
    if(parts.length!==2)return false;
    const [body,sig]=parts;
    const expected=Buffer.from(sign(body));
    const actual=Buffer.from(sig);
    if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return false;
    const p=JSON.parse(Buffer.from(body,"base64url").toString("utf8"));
    return p.v===1&&p.userId===userId&&p.binding===binding(req)&&Number.isSafeInteger(p.exp)&&p.exp>Math.floor(Date.now()/1000);
  }catch{return false;}
}
// Issuance must only be called after fresh credential verification and rate limiting.
// Cookie deletion alone does not revoke a copied credential; persistent revocation is required before activation.
