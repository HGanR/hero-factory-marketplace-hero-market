import "server-only";
import { and, eq, gt, asc, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { clients } from "@/lib/db/schema";
import { authorizeVault } from "./privacy-vault-authorization";
import { clientNameIndex, sealClientRecord, openClientRecord } from "./crm-privacy-vault";

export async function migrateClientVaultBatch(input:{userId:number;executiveAdminId:number|null;after?:string;limit?:number}){
  if(!authorizeVault({kind:"human",userId:input.userId,executiveAdminId:input.executiveAdminId},"client:lookup",input.userId))throw new Error("Forbidden");
  const limit=input.limit??10;
  if(!Number.isInteger(limit)||limit<1||limit>25)throw new Error("Invalid batch size");
  const db=await getDb();
  return db.transaction(async tx=>{
    const rows=await tx.select().from(clients).where(and(eq(clients.userId,input.userId),input.after?gt(clients.id,input.after):undefined)).orderBy(asc(clients.id)).limit(limit).for("update");
    for(const row of rows){
      const {id,userId,createdAt,updatedAt,...privateFields}=row;
      const record=JSON.parse(JSON.stringify(privateFields));
      const payload=sealClientRecord(userId,id,record);
      const decoded=openClientRecord(userId,id,payload);
      if(JSON.stringify(decoded)!==JSON.stringify(record))throw new Error("CRM vault verification failed");
      const index=clientNameIndex(userId,row.firstName+" "+row.lastName);
      // Lock source rows during snapshot creation. Legacy rows remain unchanged.
      await tx.execute(sql`INSERT INTO skipper_crm_vault (clientId,userId,nameIndex,encryptedPayload,sourceUpdatedAt)
        VALUES (${id},${userId},${index},${payload},${updatedAt})
        ON DUPLICATE KEY UPDATE
        nameIndex=IF(userId=VALUES(userId),VALUES(nameIndex),nameIndex),
        encryptedPayload=IF(userId=VALUES(userId),VALUES(encryptedPayload),encryptedPayload),
        sourceUpdatedAt=IF(userId=VALUES(userId),VALUES(sourceUpdatedAt),sourceUpdatedAt)`);
      const result=await tx.execute(sql`SELECT clientId FROM skipper_crm_vault WHERE clientId=${id} AND userId=${userId} AND encryptedPayload=${payload} AND nameIndex=${index}`);
      // MySQL driver returns [rows, fields]. Reject unknown result shapes.
      const returned=Array.isArray(result)?result[0]:null;
      if(!Array.isArray(returned)||returned.length!==1)throw new Error("CRM vault persistence verification failed");
    }
    return {processed:rows.length,nextCursor:rows.length===limit?rows[rows.length-1].id:null};
  });
}
// Internal service only. No public migration endpoint or automatic execution.
