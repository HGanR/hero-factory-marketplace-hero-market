import "server-only";
import { sql } from "drizzle-orm";
import { withSkipperCorrespondenceDb } from "./skipper-correspondence-db";
import { withSkipperCommercialDb } from "./skipper-commercial-db";

const campaignTables = ["skipper_campaign_scopes","skipper_campaign_authority_bindings","skipper_campaign_recipients","skipper_campaign_recipient_snapshots","skipper_campaign_transmission_attempts","skipper_campaign_recovery_journal","skipper_incoming_message_ownership","skipper_campaign_incoming_correspondence","skipper_campaign_incoming_scan_checkpoints","skipper_campaign_reply_queue","skipper_campaign_reply_attempts"] as const;
const foundations = ["marketplace_users","email_notifications","executive_agent_audit_logs","executive_agent_approvals","skipper_autonomous_correspondence_authorizations","skipper_autonomous_correspondence_enrollments","skipper_automatic_correspondence_authorizations","skipper_correspondence_preferences","skipper_correspondence_sync_reservations","skipper_email_verifications","skipper_governance_requests","skipper_registration_outreach_queue","skipper_commercial_scheduler_lock","skipper_commercial_scheduler_runs","skipper_incoming_correspondence","skipper_incoming_reply_queue"] as const;
const affectedColumns = [
  ["skipper_autonomous_correspondence_authorizations","authorityKind"],
  ["skipper_registration_outreach_queue","campaignRequestId"],
  ["skipper_registration_outreach_queue","campaignRunId"],
] as const;
const requiredIndexes = ["idx_skipper_queue_campaign_status","idx_skipper_queue_campaign_run"] as const;
const constraint = "skipper_authority_kind_check";
type Db = Parameters<Parameters<typeof withSkipperCorrespondenceDb>[1]>[0];
function records(rows:unknown): Record<string,unknown>[] {
  if(!Array.isArray(rows)||rows.some(r=>!r||typeof r!=="object")) throw Error("Inventory unavailable");
  return rows as Record<string,unknown>[];
}
function currentProduction(): boolean {
  return process.env.VERCEL_ENV==="production" &&
    process.env.SKIPPER_REGISTRATION_CONSENT_ONLY_ENABLED==="true" &&
    process.env.SKIPPER_CAMPAIGN_VALIDATION_MODE===undefined &&
    process.env.SKIPPER_CAMPAIGN_VALIDATION_DATABASE_URL===undefined;
}
export async function inspectProductionCampaignSchema(db:Db) {
  if(!currentProduction()) throw Error("Production configuration unavailable");
  const [idRows]=await db.execute(sql`SELECT DATABASE() AS db`);
  if(records(idRows).length!==1||records(idRows)[0].db!=="hero-market") throw Error("Production identity unavailable");
  const [tlsRows]=await db.execute(sql`SHOW SESSION STATUS LIKE 'Ssl_cipher'`);
  if(records(tlsRows).length!==1||records(tlsRows)[0].Variable_name!=="Ssl_cipher"||typeof records(tlsRows)[0].Value!=="string"||!String(records(tlsRows)[0].Value).trim()) throw Error("TLS unavailable");
  const names=[...foundations,...campaignTables];
  const [tableRows]=await db.execute(sql`SELECT TABLE_NAME AS name, TABLE_TYPE AS type FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (${sql.join(names.map(name=>sql`${name}`),sql`, `)})`);
  const visible=new Map(records(tableRows).map(r=>[r.name,r.type]));
  if(foundations.some(name=>visible.get(name)!=="BASE TABLE")||campaignTables.some(name=>visible.has(name)&&visible.get(name)!=="BASE TABLE")) throw Error("Campaign foundations unavailable");
  const presentTables=campaignTables.filter(name=>visible.get(name)==="BASE TABLE");
  const [colRows]=await db.execute(sql`SELECT TABLE_NAME AS tableName,COLUMN_NAME AS columnName,COLUMN_TYPE AS columnType,IS_NULLABLE AS nullable,COLUMN_DEFAULT AS defaultValue,COLLATION_NAME AS collation
    FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('skipper_autonomous_correspondence_authorizations','skipper_registration_outreach_queue','skipper_campaign_scopes')`);
  const columns=records(colRows);
  const find=(table:string,column:string)=>columns.find(r=>r.tableName===table&&r.columnName===column);
  // The two added indexes require existing status and dueAt columns.
  if(!find("skipper_registration_outreach_queue","status")||!find("skipper_registration_outreach_queue","dueAt")||
     !find("skipper_autonomous_correspondence_authorizations","workflow")||
     !find("skipper_autonomous_correspondence_authorizations","authorizedAt")||
     !find("skipper_autonomous_correspondence_authorizations","expiresAt")||
     !find("skipper_autonomous_correspondence_authorizations","revokedAt")||
     !find("skipper_autonomous_correspondence_authorizations","suspendedAt")) throw Error("Foundation columns unavailable");
  const presentColumns=affectedColumns.filter(([table,column])=>!!find(table,column));
  const scopeSpecialist=!!find("skipper_campaign_scopes","specialistConsultationEnabled");
  const [idxRows]=await db.execute(sql`SELECT INDEX_NAME AS indexName,COLUMN_NAME AS columnName,SEQ_IN_INDEX AS position,NON_UNIQUE AS nonUnique
    FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='skipper_registration_outreach_queue'
    AND INDEX_NAME IN ('idx_skipper_queue_campaign_status','idx_skipper_queue_campaign_run') ORDER BY INDEX_NAME,SEQ_IN_INDEX`);
  const indexes=records(idxRows);
  const namedIndexes=requiredIndexes.filter(name=>indexes.some(r=>r.indexName===name));
  const indexMatches=(name:string,columns:string[])=>{
    const rows=indexes.filter(r=>r.indexName===name);
    return rows.length===columns.length&&rows.every((r,i)=>r.columnName===columns[i]&&Number(r.position)===i+1&&Number(r.nonUnique)===1);
  };
  const [checkRows]=await db.execute(sql`SELECT CONSTRAINT_TYPE AS type FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
    WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='skipper_autonomous_correspondence_authorizations' AND CONSTRAINT_NAME='skipper_authority_kind_check'`);
  const checks=records(checkRows);
  const absent=presentTables.length===0&&presentColumns.length===0&&namedIndexes.length===0&&checks.length===0&&!scopeSpecialist;
  const authority=find("skipper_autonomous_correspondence_authorizations","authorityKind");
  const request=find("skipper_registration_outreach_queue","campaignRequestId");
  const run=find("skipper_registration_outreach_queue","campaignRunId");
  const referenceOkay=(r:Record<string,unknown>|undefined)=>r?.columnType==="char(36)"&&r.nullable==="YES"&&r.defaultValue===null&&r.collation==="ascii_bin";
  const ready=presentTables.length===campaignTables.length&&scopeSpecialist&&presentColumns.length===affectedColumns.length&&
    authority?.columnType==="varchar(16)"&&authority.nullable==="NO"&&authority.defaultValue==="legacy"&&authority.collation==="ascii_bin"&&
    referenceOkay(request)&&referenceOkay(run)&&indexMatches(requiredIndexes[0],["campaignRequestId","status","dueAt"])&&
    indexMatches(requiredIndexes[1],["campaignRunId","status"])&&checks.length===1&&checks[0].type==="CHECK";
  return {state:ready?"ready" as const:absent?"absent" as const:"partial" as const,
    campaignTables:presentTables.length,existingColumns:presentColumns.length,queueIndexes:namedIndexes.length,classificationConstraint:checks.length===1};
}
export async function productionCampaignExecutionReady(signal?:AbortSignal):Promise<boolean> {
  if(!currentProduction())return false;
  try {
    return await withSkipperCommercialDb(async db=>{
      if((await inspectProductionCampaignSchema(db)).state!=="ready")return false;
      // No scheduler acquisition before a new, committed and currently valid campaign.
      const [rows]=await db.execute(sql`SELECT COUNT(*) AS count
        FROM skipper_autonomous_correspondence_authorizations a
        JOIN skipper_campaign_authority_bindings b ON b.authorityGeneration=a.authorityGeneration
        JOIN skipper_campaign_scopes s ON s.requestId=b.requestId
        WHERE a.authorityKind='campaign' AND a.workflow='registration_outreach'
        AND a.revokedAt IS NULL AND a.suspendedAt IS NULL
        AND a.authorizedAt<=UTC_TIMESTAMP() AND a.expiresAt>UTC_TIMESTAMP()
        AND s.audience='pending_accounts'`);
      signal?.throwIfAborted();
      return records(rows).length===1&&Number(records(rows)[0].count)===1;
    },signal);
  }catch{return false;}
}
