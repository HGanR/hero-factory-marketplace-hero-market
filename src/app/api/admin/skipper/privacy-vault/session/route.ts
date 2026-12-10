import { NextRequest, NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { marketplaceUsers } from "@/lib/db/schema";
import { getAuthedUserId } from "@/lib/api/auth";
import { getExecutiveAdminUserId } from "@/lib/admin/get-executive-admin-user-id";
import { issueVaultSession, VAULT_COOKIE, VAULT_TTL_SECONDS } from "@/lib/skipper/vault-session";
import { reserveVaultAuthAttempt, registerVaultSession, revokeVaultSession } from "@/lib/skipper/vault-session-store";

export const runtime="nodejs";
const headers={"Cache-Control":"private, no-store"};
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers});
const cookie={httpOnly:true,secure:true,sameSite:"strict" as const,path:"/"};
function sameOrigin(req:NextRequest){
  const origin=req.headers.get("origin");
  return !!origin && origin===req.nextUrl.origin && req.nextUrl.protocol==="https:";
}
async function principal(req:NextRequest){
  const id=await getAuthedUserId();
  return id && id===await getExecutiveAdminUserId(req)?id:null;
}
const digest=(value:string)=>createHash("sha256").update(value).digest();
export async function POST(req:NextRequest){
  try{
    if(!sameOrigin(req))return reply({error:"Forbidden"},403);
    const id=await principal(req);
    if(!id)return reply({error:"Unauthorized"},401);
    if(!await reserveVaultAuthAttempt(id))return reply({error:"Vault unlock temporarily limited"},429);
    const body=await req.json().catch(()=>null);
    if(typeof body?.password!=="string"||body.password.length>1024)return reply({error:"Invalid credentials"},401);
    const username=(process.env.ADMIN_USERNAME??"").trim().replace(/\r?\n/g,"");
    let password=(process.env.ADMIN_PASSWORD??"").trim().replace(/\r?\n/g,"");
    if(password.startsWith("#"))password=password.slice(1);
    if(!username||!password)return reply({error:"Vault unavailable"},503);
    const db=await getDb();
    const [owner]=await db.select({id:marketplaceUsers.id}).from(marketplaceUsers).where(eq(marketplaceUsers.username,username)).limit(1);
    if(owner?.id!==id||!timingSafeEqual(digest(body.password.trim()),digest(password)))return reply({error:"Invalid credentials"},401);
    await revokeVaultSession(req,id);
    const token=issueVaultSession(req,id);
    await registerVaultSession(id,token);
    const response=reply({unlocked:true,expiresIn:VAULT_TTL_SECONDS});
    response.cookies.set(VAULT_COOKIE,token,{...cookie,maxAge:VAULT_TTL_SECONDS});
    return response;
  }catch{return reply({error:"Vault unavailable"},503);}
}
export async function DELETE(req:NextRequest){
  try{
    if(!sameOrigin(req))return reply({error:"Forbidden"},403);
    const id=await principal(req);
    if(!id)return reply({error:"Unauthorized"},401);
    await revokeVaultSession(req,id);
    const response=reply({locked:true});
    response.cookies.set(VAULT_COOKIE,"",{...cookie,maxAge:0});
    return response;
  }catch{return reply({error:"Vault lock unavailable"},503);}
}
