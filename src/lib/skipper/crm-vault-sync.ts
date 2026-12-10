import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { clients } from "@/lib/db/schema";
import { clientNameIndex, sealClientRecord, openClientRecord } from "./crm-privacy-vault";
type DB=Awaited<ReturnType<typeof getDb>>;
type Tx=Parameters<Parameters<DB["transaction"]>[0]>[0];
export async function syncClientVault(tx:Tx,userId:number,clientId:string){
  if(process.env.SKIPPER_CRM_VAULT_SYNC!=="1")return;
  const [row]=await tx.select().from(clients).where(and(eq(clients.id,clientId),eq(clients.userId,userId))).limit(1).for("update");
  if(!row)throw new Error("Client unavailable");
  const {id,userId:owner,createdAt,updatedAt,...fields}=row;
  const record=JSON.parse(JSON.stringify(fields));
  const payload=sealClientRecord(owner,id,record);
  if(JSON.stringify(openClientRecord(owner,id,payload))!==JSON.stringify(record))throw new Error("CRM vault verification failed");
  const index=clientNameIndex(owner,row.firstName+" "+row.lastName);
  await tx.execute(sql`INSERT INTO skipper_crm_vault (clientId,userId,nameIndex,encryptedPayload,sourceUpdatedAt) VALUES (${id},${owner},${index},${payload},${updatedAt})
  ON DUPLICATE KEY UPDATE nameIndex=IF(userId=VALUES(userId),VALUES(nameIndex),nameIndex),encryptedPayload=IF(userId=VALUES(userId),VALUES(encryptedPayload),encryptedPayload),sourceUpdatedAt=IF(userId=VALUES(userId),VALUES(sourceUpdatedAt),sourceUpdatedAt)`);
  const result=await tx.execute(sql`SELECT clientId FROM skipper_crm_vault WHERE clientId=${id} AND userId=${owner} AND encryptedPayload=${payload}`);
  if(!Array.isArray(result)||!Array.isArray(result[0])||result[0].length!==1)throw new Error("CRM vault persistence verification failed");
}
