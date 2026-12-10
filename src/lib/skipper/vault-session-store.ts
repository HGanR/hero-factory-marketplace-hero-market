import "server-only";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb, withIsolatedDb } from "@/lib/db";
import { VAULT_COOKIE, VAULT_TTL_SECONDS, verifyVaultSession } from "./vault-session";
import type { NextRequest } from "next/server";
const now=()=>Math.floor(Date.now()/1000);
const hash=(token:string)=>createHash("sha256").update(token).digest("hex");
function rows(result:unknown):Record<string,unknown>[]{
  if(!Array.isArray(result)||!Array.isArray(result[0]))throw new Error("Vault database unavailable");
  return result[0];
}
export async function reserveVaultAuthAttempt(userId:number){
  return withIsolatedDb(db=>db.transaction(async tx=>{
    const t=now();
    await tx.execute(sql`INSERT INTO skipper_vault_auth_attempts (userId,windowStart,attempts) VALUES (${userId},${t},0) ON DUPLICATE KEY UPDATE userId=userId`);
    const [r]=rows(await tx.execute(sql`SELECT windowStart,attempts FROM skipper_vault_auth_attempts WHERE userId=${userId} FOR UPDATE`));
    if(!r)throw new Error("Vault throttle unavailable");
    const expired=Number(r.windowStart)<=t-900;
    const count=expired?0:Number(r.attempts);
    if(!Number.isSafeInteger(count)||count<0)throw new Error("Invalid throttle state");
    if(count>=5)return false;
    await tx.execute(sql`UPDATE skipper_vault_auth_attempts SET windowStart=${expired?t:Number(r.windowStart)},attempts=${count+1} WHERE userId=${userId}`);
    return true;
  }));
}
export async function registerVaultSession(userId:number,token:string){
  const db=await getDb(),t=now();
  await db.execute(sql`INSERT INTO skipper_vault_sessions (tokenHash,userId,expiresAt,lastSeenAt) VALUES (${hash(token)},${userId},${t+VAULT_TTL_SECONDS},${t})`);
}
export async function requireActiveVaultSession(req:NextRequest,userId:number){
  if(!verifyVaultSession(req,userId))return false;
  const token=req.cookies.get(VAULT_COOKIE)?.value??"";
  const h=hash(token);
  return withIsolatedDb(db=>db.transaction(async tx=>{
    const t=now();
    const [r]=rows(await tx.execute(sql`SELECT tokenHash FROM skipper_vault_sessions WHERE tokenHash=${h} AND userId=${userId} AND revokedAt IS NULL AND expiresAt>${t} AND lastSeenAt>${t-120} FOR UPDATE`));
    if(!r)return false;
    await tx.execute(sql`UPDATE skipper_vault_sessions SET lastSeenAt=${t} WHERE tokenHash=${h} AND userId=${userId}`);
    return true;
  }));
}
export async function revokeVaultSession(req:NextRequest,userId:number){
  const token=req.cookies.get(VAULT_COOKIE)?.value;
  if(!token)return;
  const db=await getDb();
  await db.execute(sql`UPDATE skipper_vault_sessions SET revokedAt=${now()} WHERE tokenHash=${hash(token)} AND userId=${userId} AND revokedAt IS NULL`);
}
