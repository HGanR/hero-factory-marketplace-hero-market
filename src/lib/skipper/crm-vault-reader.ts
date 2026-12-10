import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { authorizeVault } from "./privacy-vault-authorization";
import { clientNameIndex, openClientRecord } from "./crm-privacy-vault";

export async function searchPrivateClients(input:{userId:number;executiveAdminId:number|null;name:string}){
  if(!authorizeVault({kind:"human",userId:input.userId,executiveAdminId:input.executiveAdminId},"client:lookup",input.userId))throw new Error("Forbidden");
  const index=clientNameIndex(input.userId,input.name);
  const db=await getDb();
  const result=await db.execute(sql`SELECT v.clientId,v.encryptedPayload
    FROM skipper_crm_vault v INNER JOIN clients c ON c.id=v.clientId AND c.userId=v.userId
    WHERE v.userId=${input.userId} AND v.nameIndex=${index}
    AND c.status='active' AND c.updatedAt=v.sourceUpdatedAt LIMIT 11`);
  const rows=Array.isArray(result)?result[0]:null;
  if(!Array.isArray(rows))throw new Error("CRM vault unavailable");
  if(rows.length>10)throw new Error("Ambiguous client search");
  return rows.map((row:unknown)=>{
    const r=row as {clientId:string;encryptedPayload:string};
    if(typeof r.clientId!=="string"||typeof r.encryptedPayload!=="string")throw new Error("CRM vault unavailable");
    const record=openClientRecord(input.userId,r.clientId,r.encryptedPayload);
    if(typeof record.firstName!=="string"||typeof record.lastName!=="string"||clientNameIndex(input.userId,record.firstName+" "+record.lastName)!==index)throw new Error("CRM vault verification failed");
    return {id:r.clientId,firstName:record.firstName,lastName:record.lastName};
  });
}
