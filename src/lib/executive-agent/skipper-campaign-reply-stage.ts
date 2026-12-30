
import {
  captureCampaignDatabaseBinding,
  campaignDatabaseBindingIsCurrent,
} from "./skipper-campaign-database-binding";
import "server-only";
import { sql } from "drizzle-orm";
import { isSkipperAuthorityGeneration } from "./skipper-authority-generation";
import { withSkipperCommercialDb } from "./skipper-commercial-db";
import { campaignRegistrationEnabled } from "./skipper-campaign-registration-claim";
import { readSkipperCommercialExecutionMode } from "./skipper-campaign-registration-stage";
import { inspectLockedSkipperCampaignIncomingScope } from "./skipper-campaign-incoming-scope";
import { inspectLockedSkipperCampaignAttemptReconciliation } from "./skipper-campaign-attempt-reconciliation";
import { retireLockedSkipperExternallyAnsweredReply } from "./skipper-campaign-reply-external-answer";
import { inspectLockedSkipperCampaignReplyCandidates } from "./skipper-campaign-reply-candidates";
import { claimSkipperCampaignReply } from "./skipper-campaign-reply-claim-execution";
import { prepareSkipperCampaignReply } from "./skipper-campaign-reply-preparation";
import { isSkipperGeneratedCampaignReplyDraft } from "./skipper-campaign-reply-draft";
import { executeSkipperCampaignReplySingleTransmission } from "./skipper-campaign-reply-attempt";
import { isSkipperCommercialProviderConfigured } from "./skipper-commercial-ai-provider";
import { createSkipperCampaignReplyMailboxGuard } from "./skipper-campaign-reply-mailbox";

const flags = [
  "SKIPPER_CAMPAIGN_REPLY_STAGE_ENABLED",
  "SKIPPER_COMMERCIAL_SCHEDULER_ENABLED",
  "SKIPPER_COMMERCIAL_HTTP_EXECUTION_ENABLED",
  "SKIPPER_AUTOMATIC_REPLY_WORKER_ENABLED",
  "SKIPPER_CORRESPONDENCE_SYNC_ENABLED",
  "SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_HEADER_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_THREAD_GATEWAY_ENABLED",
  "SKIPPER_AUTOMATIC_REPLY_SEND_ENABLED",
  "SKIPPER_LIVE_REPLY_DRAFT_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_CLAIM_EXECUTION_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_CANDIDATES_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_QUEUE_PREPARATION_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_CLAIM_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_MAILBOX_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_SCOPE_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_RECIPIENT_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_OWNERSHIP_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_CONTENT_RECOVERY_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_DISPOSITION_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_DRAFT_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_ATTEMPT_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_DISPATCH_ENABLED",
] as const;
const restricted = Object.freeze({
  replyAuthorized:false as const, notificationAuthorized:false as const,
  transmissionAuthorized:false as const, ownershipReleaseAllowed:false as const,
  automaticRetryAllowed:false as const,
});
type Page=NonNullable<Awaited<ReturnType<typeof inspectLockedSkipperCampaignReplyCandidates>>>;
type NoWork="CAMPAIGN_NOT_ACTIVE"|"CAMPAIGN_REPLIES_NOT_AUTHORIZED"|"CAMPAIGN_NO_ELIGIBLE_REPLY";
type StageOutcome=
  | {status:"none";outcomeCode:NoWork;sent:0;review:0;errors:0}
  | {status:"completed";outcomeCode:"CAMPAIGN_REPLY_SENT";sent:1;review:0;errors:0}
  | {status:"completed";outcomeCode:"CAMPAIGN_REPLY_ALREADY_ANSWERED";sent:0;review:0;errors:0}
  | {status:"completed";outcomeCode:"CAMPAIGN_REPLY_SUPPRESSED";sent:0;review:0;errors:0}
  | {status:"review";outcomeCode:"CAMPAIGN_REPLY_REVIEW_REQUIRED";sent:0;review:1;errors:0}
  | {status:"review";outcomeCode:"CAMPAIGN_REPLY_STAGE_UNCONFIRMED";sent:0|1;review:1;errors:1};
export type CampaignReplyStageReceipt=Readonly<StageOutcome & typeof restricted & {campaignRunId:string}>;
type Preflight=Readonly<{status:"none";code:NoWork}>|Readonly<{status:"already_answered"}>|Readonly<{status:"ready";page:Page;expiresAt:number;notificationsEnabled:boolean}>;
function reject():never {throw new Error("CAMPAIGN_REPLY_STAGE_UNCONFIRMED");}
export function campaignReplyStageConfigured() {
  return readSkipperCommercialExecutionMode()==="campaign" && campaignRegistrationEnabled() &&
    flags.every(flag=>process.env[flag]==="true") && isSkipperCommercialProviderConfigured();
}
function immutable(value:unknown):value is Record<string,unknown> {
  return !!value && typeof value==="object" && !Array.isArray(value) && Object.isFrozen(value) &&
    (Object.getPrototypeOf(value)===Object.prototype || Object.getPrototypeOf(value)===null) &&
    Reflect.ownKeys(value).every(key=>{
      const d=Object.getOwnPropertyDescriptor(value,key);
      return typeof key==="string" && !!d && d.enumerable && "value" in d;
    });
}
function matches(value:unknown,expected:Record<string,unknown>) {
  return immutable(value) && Object.entries(expected).every(([key,v])=>Object.getOwnPropertyDescriptor(value,key)?.value===v);
}
function result(runId:string,outcome:StageOutcome):CampaignReplyStageReceipt {
  return Object.freeze({campaignRunId:runId,...outcome,...restricted});
}

/**
 * One bounded campaign reply lifecycle under existing persistent scheduler
 * ownership. A null claim is NOT a successful empty result: only the
 * independently locked, committed preflight may establish no work.
 * No pilot fallback, repeated claim, post-send disposition or retry.
 * Output contains counts/codes only, never correspondence or provider IDs.
 */
export async function runSkipperCampaignReplyStage(runId:string,parentSignal?:AbortSignal):Promise<CampaignReplyStageReceipt> {
  let sent:0|1=0;
  try {
    parentSignal?.throwIfAborted();
    if (!campaignReplyStageConfigured() || !isSkipperAuthorityGeneration(runId)) return reject();
    const admin=(process.env.ADMIN_USERNAME??"").trim();
    const databaseBinding = captureCampaignDatabaseBinding();
    const model=process.env.SKIPPER_COMMERCIAL_AI_MODEL, key=process.env.SKIPPER_COMMERCIAL_AI_API_KEY;
    const sharedKey=process.env.OPENAI_API_KEY, sharedMode=process.env.SKIPPER_COMMERCIAL_AI_USE_EXISTING_OPENAI_KEY, providerEnvironment=process.env.VERCEL_ENV;
    if (!admin) return reject();
    const deadline=AbortSignal.timeout(170000);
    const signal=parentSignal?AbortSignal.any([deadline,parentSignal]):deadline;
    const guard=createSkipperCampaignReplyMailboxGuard(signal);
    if (!guard) return reject();
    let window:Readonly<{expiresAt:number;notificationsEnabled:boolean}>|undefined;
    const current=()=>{
      signal.throwIfAborted();
      if (!campaignReplyStageConfigured() || (process.env.ADMIN_USERNAME??"").trim()!==admin || !campaignDatabaseBindingIsCurrent(databaseBinding) ||
          process.env.SKIPPER_COMMERCIAL_AI_MODEL!==model || process.env.SKIPPER_COMMERCIAL_AI_API_KEY!==key ||
          process.env.OPENAI_API_KEY!==sharedKey || process.env.SKIPPER_COMMERCIAL_AI_USE_EXISTING_OPENAI_KEY!==sharedMode ||
          process.env.VERCEL_ENV!==providerEnvironment ||
          (window && (window.expiresAt<=Math.floor(Date.now()/1000) ||
            (window.notificationsEnabled && process.env.SKIPPER_CAMPAIGN_EXECUTIVE_NOTIFICATION_ENABLED!=="true")))) return reject();
      guard.assertCurrent();
    };
    current();
    const observed:{preflight?:Preflight}={};
    const preflight=await withSkipperCommercialDb(db=>db.transaction(async tx=>{
      current();
      const scope=await inspectLockedSkipperCampaignIncomingScope(tx,runId,"incoming_replies",signal);
      current();
      if (!immutable(scope) || scope.status==="disabled") return reject();
      const reconciliation=await inspectLockedSkipperCampaignAttemptReconciliation(tx,runId,signal);
      current();
      if (!matches(reconciliation,{runId,ownershipVerified:true,schedulerLockedInTransaction:true,
        unresolvedAttemptsPresent:false,ownershipReleaseAllowed:false,automaticRetryAllowed:false,transmissionAuthorized:false})) return reject();
      // No fresh delivery while a prior processing/review claim exists,
      // including a claim interrupted before its provider intent.
      const [holds]=await tx.execute(sql`
        SELECT 1 AS blocked FROM skipper_campaign_reply_queue
        WHERE status IN ('processing','review') LIMIT 1 FOR UPDATE
      `);
      current();
      if (!Array.isArray(holds) || holds.length!==0) return reject();
      let evidence:Preflight;
      if (scope.status==="none" && Reflect.ownKeys(scope).length===1) {
        evidence=Object.freeze({status:"none",code:"CAMPAIGN_NOT_ACTIVE"});
      } else {
        if (scope.status!=="selected" || !matches(scope,{stage:"incoming_replies",campaignRunId:runId,
          scopeVerified:true,schedulerLockedInTransaction:true,commitConfirmed:false,incomingReadAuthorized:false,
          replyAuthorized:false,notificationAuthorized:false,transmissionAuthorized:false,ownershipReleaseAllowed:false,
          specialistConsultationAuthorized:false}) || !isSkipperAuthorityGeneration(scope.campaignRequestId) ||
          !isSkipperAuthorityGeneration(scope.authorityGeneration) ||
          new Set([runId,scope.campaignRequestId,scope.authorityGeneration]).size!==3 ||
          !Number.isSafeInteger(scope.authorizedBy) || scope.authorizedBy<=0 || scope.authorizedBy>2147483647 ||
          !Number.isSafeInteger(scope.authorizedAfter) || scope.authorizedAfter<=0 ||
          scope.authorizedAfter>Math.floor(Date.now()/1000) || !Number.isSafeInteger(scope.expiresAt) ||
          scope.expiresAt<=Math.floor(Date.now()/1000) || typeof scope.repliesEnabled!=="boolean" ||
          typeof scope.notificationsEnabled!=="boolean" ||
          (scope.notificationsEnabled && process.env.SKIPPER_CAMPAIGN_EXECUTIVE_NOTIFICATION_ENABLED!=="true")) return reject();
        window=Object.freeze({expiresAt:scope.expiresAt,notificationsEnabled:scope.notificationsEnabled});
        current();
        if (!scope.repliesEnabled) {
          evidence=Object.freeze({status:"none",code:"CAMPAIGN_REPLIES_NOT_AUTHORIZED"});
        } else {
          const page=await inspectLockedSkipperCampaignReplyCandidates(tx,runId,signal);
          current();
          if (!page || !matches(page,{campaignRunId:runId,campaignRequestId:scope.campaignRequestId,
            authorityGeneration:scope.authorityGeneration,authorizedBy:scope.authorizedBy,
            mailboxConfigurationBound:true,candidateSelectionVerified:true,schedulerLockedInTransaction:true,
            commitConfirmed:false,providerIdentityVerified:false,recipientVerified:false,messageOwnershipVerified:false,
            queuePreparationAuthorized:false,queueClaimAuthorized:false,decryptionAuthorized:false,draftAuthorized:false,
            ...restricted}) || !Array.isArray(page.candidates) || !Object.isFrozen(page.candidates) ||
            page.candidates.length>10 || Reflect.ownKeys(page.candidates).length!==page.candidates.length+1 ||
            typeof page.hasMore!=="boolean" ||
            (page.hasMore && page.candidates.length!==10) || !Array.from({length:page.candidates.length},(_,i)=>i).every(i=>{
              const d=Object.getOwnPropertyDescriptor(page.candidates,String(i));
              return !!d && d.enumerable && "value" in d && immutable(d.value);
            }) ||
            scope.expiresAt<=Math.floor(Date.now()/1000)) return reject();
          guard.assertIdentity(page.mailboxKey,page.agentId);
          if (page.candidates.length===0) {
            evidence=Object.freeze({status:"none",code:"CAMPAIGN_NO_ELIGIBLE_REPLY"});
          } else if (await retireLockedSkipperExternallyAnsweredReply(tx,runId,page,signal,current)) {
            current();
            evidence=Object.freeze({status:"already_answered"});
          } else {
            evidence=Object.freeze({status:"ready",page,expiresAt:scope.expiresAt,notificationsEnabled:scope.notificationsEnabled});
          }
        }
      }
      current();
      observed.preflight=evidence;
      return evidence;
    }),signal);
    current();
    if (!observed.preflight || preflight!==observed.preflight || !immutable(preflight)) return reject();
    if (preflight.status==="none") return result(runId,{status:"none",outcomeCode:preflight.code,sent:0,review:0,errors:0});
    if (preflight.status==="already_answered") return result(runId,{status:"completed",outcomeCode:"CAMPAIGN_REPLY_ALREADY_ANSWERED",sent:0,review:0,errors:0});
    window=preflight;
    current();
    const claim=await claimSkipperCampaignReply(runId,signal,preflight.page);
    current();
    const page=preflight.page;
    if (!claim || !matches(claim,{executionRunId:runId,campaignRequestId:page.campaignRequestId,
      authorityGeneration:page.authorityGeneration,authorizedBy:page.authorizedBy,mailboxKey:page.mailboxKey,agentId:page.agentId,
      claimWrittenInTransaction:true,recipientVerified:true,messageOwnershipVerified:true,schedulerLockedInTransaction:true,
      commitConfirmed:true,decryptionAuthorized:false,draftAuthorized:false,...restricted}) ||
      !isSkipperAuthorityGeneration(claim.claimId) || !page.candidates.some(candidate=>
        candidate.incomingId===claim.incomingId && candidate.memberId===claim.memberId &&
        candidate.mailboxKey===claim.mailboxKey && candidate.agentId===claim.agentId &&
        candidate.providerMessageId===claim.providerMessageId && candidate.providerThreadId===claim.providerThreadId)) return reject();
    guard.assertIdentity(claim.mailboxKey,claim.agentId);

    const prepared=await prepareSkipperCampaignReply(claim,signal);
    current();
    if (!matches(prepared,{claimId:claim.claimId,incomingId:claim.incomingId,executionRunId:runId,memberId:claim.memberId,
      replyAuthorized:false,notificationAuthorized:false,transmissionAuthorized:false,automaticRetryAllowed:false,delegationAuthorized:false})) return reject();
    if (prepared.status==="review" || prepared.status==="suppressed") {
      if (!matches(prepared,{campaignRequestId:claim.campaignRequestId,authorityGeneration:claim.authorityGeneration,
        queueCompleted:true,commitConfirmed:true,ownershipReleaseAllowed:false,draftAuthorized:false,
        suppressionPersisted:prepared.status==="suppressed"})) return reject();
      return prepared.status==="suppressed"
        ? result(runId,{status:"completed",outcomeCode:"CAMPAIGN_REPLY_SUPPRESSED",sent:0,review:0,errors:0})
        : result(runId,{status:"review",outcomeCode:"CAMPAIGN_REPLY_REVIEW_REQUIRED",sent:0,review:1,errors:0});
    }
    if (prepared.status!=="drafted" || !isSkipperGeneratedCampaignReplyDraft(prepared) ||
        prepared.persistedAuthorityRevalidated!==true || prepared.providerMessageId!==claim.providerMessageId ||
        prepared.providerThreadId!==claim.providerThreadId) return reject();
    current();
    const accepted=await executeSkipperCampaignReplySingleTransmission(claim,prepared,signal);
    // Positive accounting is independently committed by the gateway. Keep
    // a proven accepted count even if a subsequent execution gate changes.
    if (!matches(accepted,{status:"provider_accepted",queueStatus:"sent",commitConfirmed:true,
      incomingId:claim.incomingId,claimId:claim.claimId,executionRunId:runId,campaignRequestId:claim.campaignRequestId,
      authorityGeneration:claim.authorityGeneration,authorizedBy:claim.authorizedBy,memberId:claim.memberId,
      mailboxKey:claim.mailboxKey,agentId:claim.agentId,incomingProviderMessageId:claim.providerMessageId,
      providerThreadId:claim.providerThreadId,acceptedProviderThreadId:claim.providerThreadId,
      authorityFingerprint:prepared.authorityFingerprint,contentDigest:prepared.contentDigest,journalVersion:1,...restricted}) ||
      !isSkipperAuthorityGeneration(accepted.attemptId) ||
      new Set([runId,claim.claimId,accepted.attemptId]).size!==3 ||
      typeof accepted.originalProviderMessageId!=="string" || !/^[A-Za-z0-9_-]{1,191}$/.test(accepted.originalProviderMessageId) ||
      accepted.originalProviderMessageId===claim.providerMessageId ||
      typeof accepted.messageDigest!=="string" || !/^[a-f0-9]{64}$/.test(accepted.messageDigest) ||
      typeof accepted.incomingCiphertextDigest!=="string" || !/^[a-f0-9]{64}$/.test(accepted.incomingCiphertextDigest) ||
      typeof accepted.recipientDigest!=="string" || !/^[a-f0-9]{64}$/.test(accepted.recipientDigest) ||
      (prepared.specialistEvidence ? (typeof accepted.specialistDigest!=="string" || !/^[a-f0-9]{64}$/.test(accepted.specialistDigest)) : accepted.specialistDigest!==null) ||
      typeof accepted.acceptedProviderMessageId!=="string" ||
      !/^[A-Za-z0-9_-]{1,191}$/.test(accepted.acceptedProviderMessageId) ||
      accepted.acceptedProviderMessageId===claim.providerMessageId ||
      accepted.acceptedProviderMessageId===accepted.originalProviderMessageId) return reject();
    sent=1;
    current();
    return result(runId,{status:"completed",outcomeCode:"CAMPAIGN_REPLY_SENT",sent:1,review:0,errors:0});
  } catch {
    // Never recover, repeat, clear a claim, or infer an empty stage from an
    // uncertain provider/DB result. The scheduler finalizer retains ownership.
    return result(runId,{status:"review",outcomeCode:"CAMPAIGN_REPLY_STAGE_UNCONFIRMED",sent,review:1,errors:1});
  }
}
