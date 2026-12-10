import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { requireActiveVaultSession } from "./vault-session-store";
export async function checkVaultAccess(req:NextRequest,userId:number):Promise<NextResponse|null>{
  const headers={"Cache-Control":"private, no-store"};
  try{
    if(req.method!=="GET" && (req.headers.get("origin")!==req.nextUrl.origin || req.nextUrl.protocol!=="https:"))
      return NextResponse.json({error:"Forbidden"},{status:403,headers});
    if(!await requireActiveVaultSession(req,userId))
      return NextResponse.json({error:"Privacy Vault locked",code:"VAULT_LOCKED"},{status:423,headers});
    return null;
  }catch{
    return NextResponse.json({error:"Privacy Vault unavailable",code:"VAULT_UNAVAILABLE"},{status:503,headers});
  }
}
