
import {
  captureCampaignDatabaseBinding,
  campaignDatabaseBindingIsCurrent,
} from "./skipper-campaign-database-binding";
import "server-only";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { campaignRegistrationEnabled } from "./skipper-campaign-registration-claim";
import { parseSkipperDatabaseInteger } from "./skipper-database-integer";
import { isSkipperAuthorityGeneration } from "./skipper-authority-generation";
import { normalizeCorrespondenceAddress } from "./skipper-correspondence-identity";
import { normalizeSkipperCampaignIncomingBinding } from "./skipper-campaign-incoming-encryption-binding";
import { decryptSkipperCampaignIncomingContent } from "./skipper-campaign-incoming-content-envelope";
import { requestsSkipperCampaignReplySuppression } from "./skipper-correspondence-suppression";
import type { inspectLockedSkipperCampaignIncomingScope, SkipperCampaignIncomingScope } from "./skipper-campaign-incoming-scope";
import type { CampaignConversationThread } from "./skipper-campaign-conversation-threads";
import type { CampaignIncomingScanPersistenceEvidence } from "./skipper-campaign-incoming-scan-persistence-evidence";

type Tx=Parameters<typeof inspectLockedSkipperCampaignIncomingScope>[0];
type Scope=Extract<SkipperCampaignIncomingScope,{status:"selected"}>;
const HASH=/^[a-f0-9]{64}$/;
const DOMAIN="skipper-campaign-incoming-suppression-v1:";
const TOOL="skipper_campaign_incoming_suppression";
const ACTION="campaign_response_screened";
const TARGET="campaign_incoming_correspondence";
const CLEAR=JSON.stringify({version:1,result:"no_explicit_opt_out",untrustedContent:true});
const SUPPRESSED=JSON.stringify({version:1,result:"suppressed",untrustedContent:true});
const restricted=Object.freeze({replyAuthorized:false as const,notificationAuthorized:false as const,
  transmissionAuthorized:false as const,ownershipReleaseAllowed:false as const,automaticRetryAllowed:false as const});
export function campaignIncomingSuppressionEnabled() {
  return process.env.SKIPPER_CAMPAIGN_INCOMING_SUPPRESSION_ENABLED==="true" &&
    process.env.SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED==="true" &&
    process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED==="true" && campaignRegistrationEnabled();
}
function reject():never { throw new Error("CAMPAIGN_INCOMING_SUPPRESSION_UNCONFIRMED"); }
function own(row:unknown,key:string):unknown {
  if (!row || typeof row!=="object" || Array.isArray(row)) return reject();
  const d=Object.getOwnPropertyDescriptor(row,key);
  if (!d || !("value" in d)) return reject();
  return d.value;
}
function one(rows:unknown):unknown {
  if (!Array.isArray(rows) || rows.length!==1) return reject();
  return rows[0];
}
function matches(row:unknown,expected:Record<string,string|number|null>) {
  for (const [key,v] of Object.entries(expected)) {
    const a=own(row,key);
    if (typeof v==="number" ? parseSkipperDatabaseInteger(a)!==v : a!==v) return reject();
  }
}
function frozen(row:unknown):row is Record<string,unknown> {
  return !!row && typeof row==="object" && !Array.isArray(row) && Object.isFrozen(row) &&
    Reflect.ownKeys(row).every(key=>{
      const d=Object.getOwnPropertyDescriptor(row,key);
      return typeof key==="string" && !!d && d.enumerable && "value" in d;
    });
}
function idFor(incomingId:string) {
  if (!HASH.test(incomingId)) return reject();
  const h=createHash("sha256").update(DOMAIN+incomingId,"utf8").digest("hex");
  return h.slice(0,8)+"-"+h.slice(8,12)+"-8"+h.slice(13,16)+"-8"+h.slice(17,20)+"-"+h.slice(20,32);
}
function currentScope(scope:Scope,signal:AbortSignal) {
  const admin=(process.env.ADMIN_USERNAME??"").trim(),db = captureCampaignDatabaseBinding(),
    key=process.env.SKIPPER_CORRESPONDENCE_ENCRYPTION_KEY;
  if (!frozen(scope) || scope.status!=="selected" || scope.stage!=="incoming_sync" ||
      scope.scopeVerified!==true || scope.schedulerLockedInTransaction!==true ||
      scope.incomingReadAuthorized!==false || scope.replyAuthorized!==false ||
      scope.notificationAuthorized!==false || scope.transmissionAuthorized!==false ||
      scope.commitConfirmed!==false || scope.ownershipReleaseAllowed!==false ||
      !isSkipperAuthorityGeneration(scope.campaignRunId) || !isSkipperAuthorityGeneration(scope.campaignRequestId) ||
      !isSkipperAuthorityGeneration(scope.authorityGeneration) ||
      typeof scope.repliesEnabled!=="boolean" || typeof scope.notificationsEnabled!=="boolean" ||
      !Number.isSafeInteger(scope.authorizedBy) || scope.authorizedBy<=0 || scope.authorizedBy>2147483647 ||
      !Number.isSafeInteger(scope.authorizedAfter) || !Number.isSafeInteger(scope.expiresAt) ||
      scope.authorizedAfter<=0 || !admin) return reject();
  const current=()=>{
    signal.throwIfAborted();
    const now=Math.floor(Date.now()/1000);
    if (!campaignIncomingSuppressionEnabled() || scope.authorizedAfter>now || scope.expiresAt<=now ||
        (process.env.ADMIN_USERNAME??"").trim()!==admin || !campaignDatabaseBindingIsCurrent(db) ||
        process.env.SKIPPER_CORRESPONDENCE_ENCRYPTION_KEY!==key) return reject();
  };
  current();return current;
}

/** Internal restriction-only operation. The caller has already locked the
 * active scope, exact eligible conversation and checkpoint and independently
 * verified the single newly persisted incoming row and exclusive ownership.
 * Re-read that exact encrypted record, accepted registration and immutable
 * snapshot address under the same transaction. Never accept caller text
 * or an arbitrary recipient. Do not require reply or notification permission.
 * The preference update, insert-only audit marker and checkpoint progress
 * must commit together. No provider/AI access, plaintext persistence or retry.
 */
export async function screenLockedSkipperCampaignIncomingSuppression(
  tx:Tx,scope:Scope,thread:CampaignConversationThread,evidence:CampaignIncomingScanPersistenceEvidence,
  mailbox:string,mailboxKey:string,agentId:string,signal:AbortSignal
) {
  const current=currentScope(scope,signal);
  if (!frozen(thread) || !frozen(evidence) || evidence.persistedCount!==1 ||
      evidence.evidenceCheckedInTransaction!==true || evidence.persistedEvidenceVerified!==true ||
      evidence.commitConfirmed!==false || evidence.mailboxReadAuthorized!==false ||
      evidence.persistenceAuthorized!==false ||
      Object.keys(restricted).some(k=>Object.getOwnPropertyDescriptor(evidence,k)?.value!==false) ||
      evidence.campaignRunId!==scope.campaignRunId || evidence.campaignRequestId!==scope.campaignRequestId ||
      evidence.authorityGeneration!==scope.authorityGeneration || thread.campaignRequestId!==scope.campaignRequestId ||
      thread.authorityGeneration!==scope.authorityGeneration || thread.authorizedBy!==scope.authorizedBy ||
      evidence.reservationId!==thread.reservationId || evidence.providerThreadId!==thread.providerThreadId ||
      !isSkipperAuthorityGeneration(evidence.scanId) || !Number.isSafeInteger(evidence.checkpointVersion) ||
      evidence.checkpointVersion<2 || typeof evidence.persistedRecordId!=="string" || !HASH.test(evidence.persistedRecordId) ||
      typeof evidence.providerMessageId!=="string" || !/^[A-Za-z0-9_-]{1,191}$/.test(evidence.providerMessageId) ||
      !Number.isSafeInteger(evidence.receivedAtMs) || evidence.receivedAtMs===null ||
      evidence.receivedAtMs<=thread.providerAcceptedAtMs || evidence.receivedAtMs>=scope.expiresAt*1000 ||
      evidence.receivedAtMs>Date.now() || !Number.isSafeInteger(thread.memberId) || thread.memberId<=0 ||
      normalizeCorrespondenceAddress(thread.recipientEmail)!==thread.recipientEmail ||
      normalizeCorrespondenceAddress(mailbox)!==mailbox || mailbox===thread.recipientEmail ||
      !HASH.test(mailboxKey) || createHash("sha256").update(mailbox,"utf8").digest("hex")!==mailboxKey ||
      !/^[A-Za-z0-9_.:-]{1,191}$/.test(agentId)) return reject();

  const [rows]=await tx.execute(sql`
    SELECT i.id,i.mailboxKey,i.agentId,i.campaignRequestId,i.authorityGeneration,i.incomingRunId,
      i.outboundReservationId,i.registrationAttemptId,i.authorizedBy,i.memberId,i.providerMessageId,
      i.providerThreadId,i.originalProviderMessageId,i.receivedAtMs,i.providerAcceptedAtMs,
      CASE WHEN OCTET_LENGTH(i.contentEncrypted)<=350000 THEN i.contentEncrypted ELSE NULL END AS contentEncrypted,
      p.recipientEmail
    FROM skipper_campaign_incoming_correspondence i
    INNER JOIN skipper_campaign_incoming_scan_checkpoints cp
      ON BINARY cp.campaignRequestId=BINARY i.campaignRequestId AND BINARY cp.authorityGeneration=BINARY i.authorityGeneration
      AND BINARY cp.activeRunId=BINARY i.incomingRunId AND BINARY cp.lastRunId=BINARY i.incomingRunId
      AND BINARY cp.attemptReservationId=BINARY i.outboundReservationId AND BINARY cp.attemptThreadId=BINARY i.providerThreadId
      AND BINARY cp.mailboxKey=BINARY i.mailboxKey AND BINARY cp.agentId=BINARY i.agentId AND cp.authorizedBy=i.authorizedBy
      AND cp.scanState='running' AND BINARY cp.scanId=BINARY ${evidence.scanId} AND cp.checkpointVersion=${evidence.checkpointVersion}
      AND i.createdAt>=cp.updatedAt AND cp.scanCompletedAt IS NULL
    INNER JOIN skipper_incoming_message_ownership o
      ON BINARY o.mailboxKey=BINARY i.mailboxKey AND BINARY o.agentId=BINARY i.agentId
      AND BINARY o.providerMessageId=BINARY i.providerMessageId AND BINARY o.providerThreadId=BINARY i.providerThreadId
      AND BINARY o.ownerRecordId=BINARY i.id AND BINARY o.campaignRequestId=BINARY i.campaignRequestId
      AND o.ownerKind='campaign' AND o.ownershipVersion=1 AND o.acquiredAt<=i.createdAt
    INNER JOIN skipper_campaign_transmission_attempts j
      ON BINARY j.attemptId=BINARY i.registrationAttemptId AND BINARY j.reservationId=BINARY i.outboundReservationId
      AND BINARY j.campaignRequestId=BINARY i.campaignRequestId AND BINARY j.authorityGeneration=BINARY i.authorityGeneration
      AND j.memberId=i.memberId AND j.authorizedBy=i.authorizedBy AND j.status='provider_accepted'
      AND j.journalVersion=1 AND j.campaignMetadataVersion=2 AND j.providerAcceptedAt IS NOT NULL
      AND BINARY j.providerMessageId=BINARY i.originalProviderMessageId AND BINARY j.providerThreadId=BINARY i.providerThreadId
    INNER JOIN skipper_campaign_recipients r ON BINARY r.requestId=BINARY i.campaignRequestId AND r.memberId=i.memberId
    INNER JOIN skipper_correspondence_preferences p ON p.memberId=i.memberId AND BINARY p.recipientEmail=BINARY r.recipientEmail
    WHERE BINARY i.id=BINARY ${evidence.persistedRecordId} AND BINARY p.recipientEmail=BINARY ${thread.recipientEmail}
      AND p.suppressedAt IS NULL AND p.consentRecordedAt IS NOT NULL AND p.consentRecordedAt<=UTC_TIMESTAMP(6)
      AND i.encryptionBindingVersion=1 AND i.contentVersion=1 AND i.senderAddressMatched=1
      AND i.cryptographicAuthenticationVerified=0 AND i.untrustedContent=1
      AND i.createdAt<=UTC_TIMESTAMP(6) AND UTC_TIMESTAMP(6)<FROM_UNIXTIME(${scope.expiresAt})
    LIMIT 2 FOR UPDATE
  `);
  current();
  const row=one(rows);
  const binding=normalizeSkipperCampaignIncomingBinding({
    ...Object.fromEntries(["id","mailboxKey","agentId","campaignRequestId","authorityGeneration","incomingRunId",
      "outboundReservationId","registrationAttemptId","providerMessageId","providerThreadId","originalProviderMessageId"].map(k=>[k,own(row,k)])),
    ...Object.fromEntries(["authorizedBy","memberId","receivedAtMs","providerAcceptedAtMs"].map(k=>[k,parseSkipperDatabaseInteger(own(row,k))])),
  });
  if (!binding || binding.id!==evidence.persistedRecordId || binding.mailboxKey!==mailboxKey || binding.agentId!==agentId ||
      binding.campaignRequestId!==scope.campaignRequestId || binding.authorityGeneration!==scope.authorityGeneration ||
      binding.incomingRunId!==scope.campaignRunId || binding.authorizedBy!==scope.authorizedBy ||
      binding.memberId!==thread.memberId || binding.outboundReservationId!==thread.reservationId ||
      binding.registrationAttemptId!==thread.registrationAttemptId || binding.providerMessageId!==evidence.providerMessageId ||
      binding.providerThreadId!==thread.providerThreadId || binding.originalProviderMessageId!==thread.providerMessageId ||
      binding.receivedAtMs!==evidence.receivedAtMs || binding.providerAcceptedAtMs!==thread.providerAcceptedAtMs ||
      own(row,"recipientEmail")!==thread.recipientEmail) return reject();
  const cipher=own(row,"contentEncrypted");
  if (typeof cipher!=="string" || cipher.length>350000) return reject();
  const message=decryptSkipperCampaignIncomingContent(binding,cipher,thread.recipientEmail,mailbox);
  current();
  if (!frozen(message) || message.id!==binding.id || message.authenticatedDecryptionConfirmed!==true ||
      message.senderAddressMatched!==true || message.senderIdentityVerified!==false ||
      message.cryptographicAuthenticationVerified!==false || message.untrustedContent!==true ||
      message.replyAuthorized!==false || message.notificationAuthorized!==false || message.transmissionAuthorized!==false ||
      message.ownershipReleaseAllowed!==false || message.persistenceAuthorized!==false || message.commitConfirmed!==false ||
      message.senderEmail!==thread.recipientEmail || message.recipientMailbox!==mailbox ||
      message.providerMessageId!==binding.providerMessageId || message.providerThreadId!==binding.providerThreadId ||
      message.receivedAtMs!==binding.receivedAtMs || typeof message.subject!=="string" || typeof message.bodyText!=="string") return reject();

  // A restrictive local decision, never a reply/delegation instruction.
  const suppressed=requestsSkipperCampaignReplySuppression(message.subject,message.bodyText);
  if (typeof suppressed!=="boolean") return reject();
  current();
  if (suppressed) {
    const [changed]=await tx.execute(sql`
      UPDATE skipper_correspondence_preferences SET suppressedAt=COALESCE(suppressedAt,UTC_TIMESTAMP())
      WHERE memberId=${binding.memberId} AND BINARY recipientEmail=BINARY ${thread.recipientEmail}
        AND suppressedAt IS NULL AND consentRecordedAt IS NOT NULL AND consentRecordedAt<=UTC_TIMESTAMP(6)
        AND UTC_TIMESTAMP(6)<FROM_UNIXTIME(${scope.expiresAt})
    `);
    current();
    if (own(changed,"affectedRows")!==1) return reject();
    const [confirmed]=await tx.execute(sql`
      SELECT memberId,recipientEmail,CASE WHEN suppressedAt IS NOT NULL AND suppressedAt<=UTC_TIMESTAMP(6)
        THEN 1 ELSE 0 END AS suppressionVerified
      FROM skipper_correspondence_preferences
      WHERE memberId=${binding.memberId} AND BINARY recipientEmail=BINARY ${thread.recipientEmail}
      LIMIT 2 FOR UPDATE
    `);
    current();matches(one(confirmed),{memberId:binding.memberId,recipientEmail:thread.recipientEmail,suppressionVerified:1});
  }
  // createdAt is TIMESTAMP(0). Use whole seconds so fractional rounding
  // cannot make the new marker look future-dated on its immediate readback.
  // One immutable marker even for a non-opt-out. This makes unscreened
  // historical rows detectable without plaintext or new schema.
  const id=idFor(binding.id);
  const input=JSON.stringify({version:1,incomingId:binding.id,campaignRequestId:binding.campaignRequestId,
    authorityGeneration:binding.authorityGeneration,incomingRunId:binding.incomingRunId,memberId:binding.memberId,
    ciphertextDigest:createHash("sha256").update(cipher,"utf8").digest("hex")});
  const output=suppressed?SUPPRESSED:CLEAR;
  const [inserted]=await tx.execute(sql`
    INSERT INTO executive_agent_audit_logs
      (id,adminUserId,prompt,toolName,actionType,targetType,targetId,inputJson,outputJson,approvalStatus,createdAt)
    VALUES (${id},${binding.authorizedBy},NULL,${TOOL},${ACTION},${TARGET},${binding.id},${input},${output},'not_required',UTC_TIMESTAMP())
  `);
  current();
  if (own(inserted,"affectedRows")!==1) return reject();
  const [audit]=await tx.execute(sql`
    SELECT id,adminUserId,prompt,toolName,actionType,targetType,targetId,inputJson,outputJson,approvalStatus,
      CASE WHEN createdAt<=UTC_TIMESTAMP(6) THEN 1 ELSE 0 END AS recorded
    FROM executive_agent_audit_logs WHERE BINARY id=BINARY ${id} LIMIT 2 FOR UPDATE
  `);
  current();
  matches(one(audit),{id,adminUserId:binding.authorizedBy,prompt:null,toolName:TOOL,actionType:ACTION,targetType:TARGET,
    targetId:binding.id,inputJson:input,outputJson:output,approvalStatus:"not_required",recorded:1});
  return Object.freeze({incomingId:binding.id,memberId:binding.memberId,campaignRunId:binding.incomingRunId,
    screeningRecordedInTransaction:true as const,suppressionPersisted:suppressed,commitConfirmed:false as const,...restricted});
}

/** An empty conversation page is not enough if an earlier persisted message
 * lacks its exact screening audit. Never auto-replay an unknown historical
 * record. Require a matching deterministic marker and continued suppression
 * for opted-out recipients; keep the checkpoint held on any discrepancy.
 */
export async function assertLockedSkipperCampaignIncomingSuppressionCoverage(
  tx:Tx,runId:string,scope:Scope|Readonly<{status:"none"}>,signal:AbortSignal
) {
  if (!isSkipperAuthorityGeneration(runId) || !frozen(scope) ||
      (scope.status==="selected" && scope.campaignRunId!==runId)) return reject();
  const admin=(process.env.ADMIN_USERNAME??"").trim(),db = captureCampaignDatabaseBinding();
  const current=scope.status==="selected" ? currentScope(scope,signal) : ()=>{
    signal.throwIfAborted();
    if (scope.status!=="none" || Reflect.ownKeys(scope).length!==1 || !admin ||
        !campaignIncomingSuppressionEnabled() || (process.env.ADMIN_USERNAME??"").trim()!==admin ||
        !campaignDatabaseBindingIsCurrent(db)) return reject();
  };
  current();
  const [rows]=await tx.execute(sql`
    SELECT 1 AS blocked FROM skipper_campaign_incoming_correspondence i
    WHERE NOT EXISTS (
        SELECT 1 FROM executive_agent_audit_logs a
        WHERE a.adminUserId=i.authorizedBy AND BINARY a.targetId=BINARY i.id
          AND BINARY a.toolName=BINARY ${TOOL} AND BINARY a.actionType=BINARY ${ACTION}
          AND BINARY a.targetType=BINARY ${TARGET} AND a.prompt IS NULL AND a.approvalStatus='not_required'
          AND BINARY a.id=BINARY CONCAT(
            SUBSTRING(SHA2(CONCAT(${DOMAIN},i.id),256),1,8),'-',
            SUBSTRING(SHA2(CONCAT(${DOMAIN},i.id),256),9,4),'-8',
            SUBSTRING(SHA2(CONCAT(${DOMAIN},i.id),256),14,3),'-8',
            SUBSTRING(SHA2(CONCAT(${DOMAIN},i.id),256),18,3),'-',
            SUBSTRING(SHA2(CONCAT(${DOMAIN},i.id),256),21,12))
          AND BINARY a.inputJson=BINARY CONCAT('{"version":1,"incomingId":"',i.id,
            '","campaignRequestId":"',i.campaignRequestId,'","authorityGeneration":"',i.authorityGeneration,
            '","incomingRunId":"',i.incomingRunId,'","memberId":',i.memberId,
            ',"ciphertextDigest":"',SHA2(i.contentEncrypted,256),'"}')
          AND a.createdAt<=CURRENT_TIMESTAMP
          AND (
            BINARY a.outputJson=BINARY ${CLEAR} OR (
              BINARY a.outputJson=BINARY ${SUPPRESSED} AND EXISTS (
                SELECT 1 FROM skipper_campaign_recipients r
                INNER JOIN skipper_correspondence_preferences p ON p.memberId=r.memberId AND BINARY p.recipientEmail=BINARY r.recipientEmail
                WHERE BINARY r.requestId=BINARY i.campaignRequestId AND r.memberId=i.memberId
                  AND p.suppressedAt IS NOT NULL AND p.suppressedAt<=UTC_TIMESTAMP(6)
              )
            )
          )
      )
    LIMIT 1 FOR UPDATE
  `);
  current();
  if (!Array.isArray(rows) || rows.length!==0) return reject();
  return Object.freeze({campaignRequestId:scope.status==="selected"?scope.campaignRequestId:null,campaignRunId:runId,
    suppressionCoverageVerified:true as const,commitConfirmed:false as const,...restricted});
}

