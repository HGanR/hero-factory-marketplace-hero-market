
import {
  captureCampaignDatabaseBinding,
  campaignDatabaseBindingIsCurrent,
} from "./skipper-campaign-database-binding";
import "server-only";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import type * as schema from "@/lib/db/schema";
import { inspectLockedSkipperCampaignIncomingScope, type SkipperCampaignIncomingScope } from "./skipper-campaign-incoming-scope";
import { inspectLockedSkipperCampaignNotificationGrant } from "./skipper-campaign-reply-grant-evidence";
import { normalizeSkipperCampaignIncomingBinding, type CampaignIncomingEncryptionBinding } from "./skipper-campaign-incoming-encryption-binding";
import { parseSkipperDatabaseInteger } from "./skipper-database-integer";
import { isSkipperAuthorityGeneration } from "./skipper-authority-generation";

type Tx = Parameters<typeof inspectLockedSkipperCampaignIncomingScope>[0];
type Scope = Extract<SkipperCampaignIncomingScope,{status:"selected"}>;
type Db = Pick<MySql2Database<typeof schema>,"execute">;
const TOOL = "skipper_campaign_response_notification";
const ACTION = "campaign_response_received";
const TARGET = "campaign_incoming_correspondence";
const OUTPUT = JSON.stringify({version:1,event:"response_received",channel:"executive_briefing",untrustedContent:true});
const HASH = /^[a-f0-9]{64}$/;
export const campaignExecutiveNotificationsEnabled = () => process.env.SKIPPER_CAMPAIGN_EXECUTIVE_NOTIFICATION_ENABLED === "true";
function reject():never { throw new Error("CAMPAIGN_EXECUTIVE_NOTIFICATION_UNCONFIRMED"); }
function own(row:unknown,key:string):unknown {
  if (!row || typeof row !== "object" || Array.isArray(row)) return reject();
  const d=Object.getOwnPropertyDescriptor(row,key);
  if (!d || !("value" in d)) return reject();
  return d.value;
}
function single(rows:unknown):unknown {
  if (!Array.isArray(rows) || rows.length !== 1) return reject();
  return rows[0];
}
function matches(row:unknown,expected:Record<string,string|number|null>) {
  for(const [k,v] of Object.entries(expected)){
    const actual=own(row,k);
    if (typeof v==="number" ? parseSkipperDatabaseInteger(actual)!==v : actual!==v) return reject();
  }
}
function sameScope(a:Scope,b:Scope) {
  if (!Object.isFrozen(a) || !Object.isFrozen(b) || Reflect.ownKeys(a).length!==Reflect.ownKeys(b).length) return false;
  return Reflect.ownKeys(a).every(key=>{
    const l=Object.getOwnPropertyDescriptor(a,key),r=Object.getOwnPropertyDescriptor(b,key);
    return !!l && !!r && l.enumerable && r.enumerable && "value" in l && "value" in r && Object.is(l.value,r.value);
  });
}
/** Stable UUIDv8-form primary key: one notice per incoming message, across runs.
 * A collision rejects the transaction rather than overwriting an audit record. */
function noticeId(incomingId:string) {
  if (!HASH.test(incomingId)) return reject();
  const h=createHash("sha256").update(JSON.stringify(["skipper-campaign-response-notification-v1",incomingId])).digest("hex");
  return h.slice(0,8)+"-"+h.slice(8,12)+"-8"+h.slice(13,16)+"-8"+h.slice(17,20)+"-"+h.slice(20,32);
}
function inputJson(binding:Pick<CampaignIncomingEncryptionBinding,"id"|"campaignRequestId"|"authorityGeneration"|"incomingRunId"|"memberId"|"receivedAtMs">,fingerprint:string){
  return JSON.stringify({version:1,incomingId:binding.id,campaignRequestId:binding.campaignRequestId,
    authorityGeneration:binding.authorityGeneration,incomingRunId:binding.incomingRunId,
    memberId:binding.memberId,receivedAtMs:binding.receivedAtMs,authorityFingerprint:fingerprint});
}

/** Internal only. Called after encrypted incoming INSERT and exact readback,
 * in the SAME transaction. Re-read current scope and original grant rather
 * than treating reply permission or a caller-supplied admin ID as authority.
 * No provider request, AI inference, queue mutation or raw correspondence. */
export async function recordLockedSkipperCampaignExecutiveNotification(
  tx:Tx, previous:Scope, input:CampaignIncomingEncryptionBinding, signal:AbortSignal
) {
  const admin=(process.env.ADMIN_USERNAME??"").trim();
  const databaseUrl = captureCampaignDatabaseBinding();
  const current=()=>{
    signal.throwIfAborted();
    if (!campaignExecutiveNotificationsEnabled() || !admin ||
        (process.env.ADMIN_USERNAME??"").trim()!==admin || !campaignDatabaseBindingIsCurrent(databaseUrl) ||
        previous.authorizedAfter>Math.floor(Date.now()/1000) || previous.expiresAt<=Math.floor(Date.now()/1000)) reject();
  };
  if (!previous || !Object.isFrozen(previous) || previous.status!=="selected" ||
      previous.stage!=="incoming_sync" || previous.notificationsEnabled!==true ||
      previous.scopeVerified!==true || previous.schedulerLockedInTransaction!==true ||
      previous.commitConfirmed!==false || previous.notificationAuthorized!==false ||
      previous.transmissionAuthorized!==false || !isSkipperAuthorityGeneration(previous.campaignRunId)) return reject();
  current();
  const b=normalizeSkipperCampaignIncomingBinding(input);
  if (!b || !Object.isFrozen(input) || b.incomingRunId!==previous.campaignRunId ||
      b.campaignRequestId!==previous.campaignRequestId || b.authorityGeneration!==previous.authorityGeneration ||
      b.authorizedBy!==previous.authorizedBy || b.receivedAtMs<previous.authorizedAfter*1000 ||
      b.receivedAtMs>=previous.expiresAt*1000 || b.receivedAtMs>Date.now()) return reject();
  const scope=await inspectLockedSkipperCampaignIncomingScope(tx,b.incomingRunId,"incoming_sync",signal);
  current();
  if (scope.status!=="selected" || !sameScope(previous,scope)) return reject();
  const grant=await inspectLockedSkipperCampaignNotificationGrant(tx,scope,signal);
  current();
  if (!Object.isFrozen(grant) || grant.grantVerified!==true || grant.transmissionAuthorized!==false ||
      !HASH.test(grant.requestFingerprint)) return reject();
  // Exact owned message, linked to the already accepted registration
  // attempt, matching the newly inserted encrypted correspondence.
  const [rows]=await tx.execute(sql`
    SELECT i.id,i.campaignRequestId,i.authorityGeneration,i.incomingRunId,i.authorizedBy,i.memberId,
      i.mailboxKey,i.agentId,i.outboundReservationId,i.registrationAttemptId,i.providerMessageId,
      i.providerThreadId,i.originalProviderMessageId,i.receivedAtMs,i.providerAcceptedAtMs
    FROM skipper_campaign_incoming_correspondence i
    INNER JOIN skipper_incoming_message_ownership o
      ON BINARY o.mailboxKey=BINARY i.mailboxKey AND BINARY o.agentId=BINARY i.agentId
      AND BINARY o.providerMessageId=BINARY i.providerMessageId AND BINARY o.providerThreadId=BINARY i.providerThreadId
      AND BINARY o.ownerRecordId=BINARY i.id AND BINARY o.campaignRequestId=BINARY i.campaignRequestId
      AND o.ownerKind='campaign' AND o.ownershipVersion=1
    INNER JOIN skipper_campaign_transmission_attempts j
      ON BINARY j.attemptId=BINARY i.registrationAttemptId AND BINARY j.reservationId=BINARY i.outboundReservationId
      AND BINARY j.campaignRequestId=BINARY i.campaignRequestId AND BINARY j.authorityGeneration=BINARY i.authorityGeneration
      AND j.memberId=i.memberId AND j.authorizedBy=i.authorizedBy
      AND BINARY j.providerMessageId=BINARY i.originalProviderMessageId AND BINARY j.providerThreadId=BINARY i.providerThreadId
      AND j.status='provider_accepted' AND j.journalVersion=1 AND j.campaignMetadataVersion=2
      AND j.providerAcceptedAt IS NOT NULL
    WHERE BINARY i.id=BINARY ${b.id} AND i.contentVersion=1 AND i.encryptionBindingVersion=1
      AND i.senderAddressMatched=1 AND i.cryptographicAuthenticationVerified=0 AND i.untrustedContent=1
      AND i.createdAt<=UTC_TIMESTAMP(6) AND o.acquiredAt<=i.createdAt
      AND UTC_TIMESTAMP(6)<FROM_UNIXTIME(${scope.expiresAt})
    LIMIT 2 FOR UPDATE
  `);
  current();
  matches(single(rows),b);
  const id=noticeId(b.id);
  const payload=inputJson(b,grant.requestFingerprint);
  // No email address, subject, body, provider token, or ciphertext enters the notice.
  const [inserted]=await tx.execute(sql`
    INSERT INTO executive_agent_audit_logs
      (id,adminUserId,prompt,toolName,actionType,targetType,targetId,inputJson,outputJson,approvalStatus,createdAt)
    VALUES (${id},${b.authorizedBy},NULL,${TOOL},${ACTION},${TARGET},${b.id},${payload},${OUTPUT},'not_required',UTC_TIMESTAMP(6))
  `);
  current();
  if (own(inserted,"affectedRows")!==1) return reject();
  const [confirmed]=await tx.execute(sql`
    SELECT id,adminUserId,prompt,toolName,actionType,targetType,targetId,inputJson,outputJson,approvalStatus,
      CASE WHEN createdAt<=UTC_TIMESTAMP(6) THEN 1 ELSE 0 END AS recorded
    FROM executive_agent_audit_logs WHERE BINARY id=BINARY ${id} LIMIT 2 FOR UPDATE
  `);
  current();
  matches(single(confirmed),{id,adminUserId:b.authorizedBy,prompt:null,toolName:TOOL,actionType:ACTION,
    targetType:TARGET,targetId:b.id,inputJson:payload,outputJson:OUTPUT,approvalStatus:"not_required",recorded:1});
  return Object.freeze({id,incomingId:b.id,adminUserId:b.authorizedBy,notificationRecordedInTransaction:true as const,
    commitConfirmed:false as const,notificationAuthorized:false as const,transmissionAuthorized:false as const});
}

/** Read only an authenticated executive's persisted notices, not inbox/AI
 * data. Recent means recorded during the previous 24 hours; capped at ten
 * items (+ one overflow indicator). No access or notification grant results. */
export async function readSkipperCampaignExecutiveNotificationSignals(db:Db,adminUserId:number) {
  if (!Number.isSafeInteger(adminUserId) || adminUserId<=0 || adminUserId>2147483647) return reject();
  const [rows]=await db.execute(sql`
    SELECT a.id,a.adminUserId,a.targetId,
      CASE WHEN OCTET_LENGTH(a.outputJson)<=512 THEN a.outputJson ELSE NULL END AS outputJson,
      CASE WHEN OCTET_LENGTH(a.inputJson)<=2048 THEN a.inputJson ELSE NULL END AS inputJson,
      i.id AS incomingId,i.campaignRequestId,i.authorityGeneration,i.incomingRunId,i.memberId,i.receivedAtMs,
      g.requestFingerprint
    FROM executive_agent_audit_logs a
    INNER JOIN skipper_campaign_incoming_correspondence i ON BINARY i.id=BINARY a.targetId AND i.authorizedBy=a.adminUserId
    INNER JOIN skipper_governance_requests g ON BINARY g.requestId=BINARY i.campaignRequestId
      AND g.adminUserId=a.adminUserId AND g.status='committed' AND g.action='grant' AND g.workflow='registration_outreach'
      AND g.auditId IS NOT NULL AND g.resolvedAt IS NOT NULL AND g.rejectionCode IS NULL
    INNER JOIN skipper_campaign_scopes s ON BINARY s.requestId=BINARY i.campaignRequestId
      AND s.adminUserId=a.adminUserId AND BINARY s.requestFingerprint=BINARY g.requestFingerprint
      AND s.notificationsEnabled=1 AND s.audience='pending_accounts'
    WHERE a.adminUserId=${adminUserId} AND BINARY a.toolName=BINARY ${TOOL}
      AND BINARY a.actionType=BINARY ${ACTION} AND BINARY a.targetType=BINARY ${TARGET}
      AND a.prompt IS NULL AND a.approvalStatus='not_required'
      AND a.createdAt>=CURRENT_TIMESTAMP - INTERVAL 1 DAY AND a.createdAt<=CURRENT_TIMESTAMP
    ORDER BY a.createdAt DESC,a.id ASC LIMIT 11
  `);
  if (!Array.isArray(rows) || rows.length>11) return reject();
  const seen=new Set<string>();
  const notices=rows.map(row=>{
    const id=own(row,"incomingId"),campaignRequestId=own(row,"campaignRequestId"),
      authorityGeneration=own(row,"authorityGeneration"),incomingRunId=own(row,"incomingRunId"),
      fingerprint=own(row,"requestFingerprint");
    const memberId=parseSkipperDatabaseInteger(own(row,"memberId"));
    const receivedAtMs=parseSkipperDatabaseInteger(own(row,"receivedAtMs"));
    if (typeof id!=="string" || !HASH.test(id) || seen.has(id) ||
        !isSkipperAuthorityGeneration(campaignRequestId) || !isSkipperAuthorityGeneration(authorityGeneration) ||
        !isSkipperAuthorityGeneration(incomingRunId) || typeof fingerprint!=="string" || !HASH.test(fingerprint) ||
        !Number.isSafeInteger(memberId) || memberId<=0 || !Number.isSafeInteger(receivedAtMs) ||
        receivedAtMs<=0 || receivedAtMs>Date.now()) return reject();
    seen.add(id);
    matches(row,{id:noticeId(id),adminUserId,targetId:id,outputJson:OUTPUT,
      inputJson:inputJson({id,campaignRequestId,authorityGeneration,incomingRunId,memberId,receivedAtMs},fingerprint)});
    return Object.freeze({memberId,receivedAt:new Date(receivedAtMs).toISOString()});
  });
  return Object.freeze({notices:Object.freeze(notices.slice(0,10)),moreAvailable:notices.length>10});
}
