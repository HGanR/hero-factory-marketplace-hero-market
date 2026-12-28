
import {
  captureCampaignDatabaseBinding,
  campaignDatabaseBindingIsCurrent,
} from "./skipper-campaign-database-binding";
import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { withLockedSkipperCampaignReplyContent, withLockedSkipperCampaignReplyDispatch, type CampaignReplyCommittedClaim } from "./skipper-campaign-reply-locked-content";
import { isSkipperGeneratedCampaignReplyDraft, type CampaignGeneratedReplyDraft } from "./skipper-campaign-reply-draft";
import { revalidateSkipperCampaignSpecialistEvidence, revalidateLockedSkipperCampaignSpecialistEvidence } from "./skipper-campaign-specialist-consultation";
import { requestsSkipperCampaignReplySuppression } from "./skipper-correspondence-suppression";
import { buildSkipperThreadedReply } from "./skipper-threaded-reply-mime";
import { isSkipperAuthorityGeneration } from "./skipper-authority-generation";
import { parseSkipperDatabaseInteger } from "./skipper-database-integer";
import { withSkipperCommercialDb } from "./skipper-commercial-db";
import { inspectLockedSkipperCampaignIncomingExecutionFence } from "./skipper-campaign-incoming-execution-fence";
import { campaignRegistrationEnabled } from "./skipper-campaign-registration-claim";
import { createSkipperCampaignReplyMailboxGuard } from "./skipper-campaign-reply-mailbox";
import { getSkipperGoogleConfig } from "./skipper-google-config";
import { getValidSkipperGoogleAccessToken } from "@/lib/agent-plugins/google-token";
import { readSkipperBoundedJson } from "./skipper-bounded-json";
import { validateSkipperCampaignThreadMetadata } from "./skipper-campaign-thread-metadata";
import { validateSkipperCampaignMessageIdentity } from "./skipper-campaign-message-identity";
import { deriveSkipperCampaignSubjectDigest } from "./skipper-campaign-message-subject";


type Claim = CampaignReplyCommittedClaim;
type Tx = Parameters<typeof inspectLockedSkipperCampaignIncomingExecutionFence>[0];
const flags = [
  "SKIPPER_CAMPAIGN_REPLY_ATTEMPT_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_DISPOSITION_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_DRAFT_ENABLED",
  "SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED",
  "SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED",
  "SKIPPER_OUTREACH_SEND_ENABLED",
  "SKIPPER_AUTOMATIC_REPLY_SEND_ENABLED",
  "SKIPPER_LIVE_REPLY_DRAFT_ENABLED",
] as const;
const enabled = () => flags.every(flag=>process.env[flag]==="true");
function reject(): never { throw new Error("CAMPAIGN_REPLY_ATTEMPT_UNCONFIRMED"); }
const hash = (value:string) => createHash("sha256").update(value,"utf8").digest("hex");
const digest = /^[a-f0-9]{64}$/;
const providerId = /^[A-Za-z0-9_-]{1,191}$/;

function own(value: unknown,key: string): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return reject();
  const prop = Object.getOwnPropertyDescriptor(value,key);
  if (!prop || !("value" in prop)) return reject();
  return prop.value;
}
function row(rows: unknown): unknown {
  if (!Array.isArray(rows) || rows.length !== 1) return reject();
  return rows[0];
}
function oneMutation(result: unknown): void {
  if (own(result,"affectedRows") !== 1) reject();
}

const restricted = Object.freeze({transmissionAuthorized:false as const,
  replyAuthorized:false as const,notificationAuthorized:false as const,
  ownershipReleaseAllowed:false as const,automaticRetryAllowed:false as const});

type Binding = Readonly<{
  incomingId:string; attemptId:string; claimId:string; executionRunId:string;
  campaignRequestId:string; authorityGeneration:string; authorizedBy:number; memberId:number;
  mailboxKey:string; agentId:string; incomingProviderMessageId:string; originalProviderMessageId:string;
  providerThreadId:string; authorityFingerprint:string; recipientDigest:string;
  incomingCiphertextDigest:string; contentDigest:string; messageDigest:string;
  specialistDigest:string|null; journalVersion:1;
}>;
export type CampaignReplyAttemptReceipt = Readonly<Binding & typeof restricted & {
  status:"intent_recorded"; commitConfirmed:true;
}>;
// Keep the database configuration fingerprint process-local; never put credentials in a receipt.
const fresh = new WeakMap<object,string>();

/** Use the existing text-only MIME builder. This request is deterministic,
 * has exactly one recipient, no attachment or arbitrary To/Cc/Bcc/headers,
 * and references the exact recovered Message-ID. A future provider gateway
 * must independently verify the live mailbox, metadata and latest thread.
 * This function creates no provider capability. Never log the returned raw. */
export function buildSkipperCampaignReplyAttemptRequest(draft: CampaignGeneratedReplyDraft) {
  if (!isSkipperGeneratedCampaignReplyDraft(draft)) return reject();
  const mime = buildSkipperThreadedReply({
    recipientEmail:draft.recipientEmail,subject:draft.originalSubject,bodyText:draft.bodyText,
    gmailThreadId:draft.providerThreadId,inReplyTo:draft.internetMessageId,
    references:draft.internetMessageId,
  });
  if (mime.threadId !== draft.providerThreadId || typeof mime.raw !== "string" ||
      !/^[A-Za-z0-9_-]{1,131072}$/.test(mime.raw)) return reject();
  const body = JSON.stringify({raw:mime.raw,threadId:mime.threadId});
  return Object.freeze({body,messageDigest:hash(body),transmissionAuthorized:false as const});
}

function matchesBinding(value:unknown,b:Binding) {
  for (const [key,expected] of Object.entries(b)) {
    const actual = own(value,key);
    if (typeof expected === "number"
      ? parseSkipperDatabaseInteger(actual) !== expected : actual !== expected) reject();
  }
}

async function inspectAttempt(tx:Tx,b:Binding,status:"intent_recorded"|"provider_accepted",accepted?:Readonly<{id:string;threadId:string}>) {
  const [rows] = await tx.execute(sql`
    SELECT incomingId, attemptId, claimId, executionRunId, campaignRequestId, authorityGeneration,
      authorizedBy, memberId, mailboxKey, agentId, incomingProviderMessageId, originalProviderMessageId,
      providerThreadId, authorityFingerprint, recipientDigest, incomingCiphertextDigest, contentDigest,
      messageDigest, specialistDigest, journalVersion, status, acceptedProviderMessageId, acceptedProviderThreadId,
      CASE WHEN recordedAt IS NOT NULL AND recordedAt <= UTC_TIMESTAMP(6) THEN 1 ELSE 0 END AS recordedVerified,
      CASE WHEN providerAcceptedAt IS NULL THEN 0
        WHEN providerAcceptedAt >= recordedAt AND providerAcceptedAt <= UTC_TIMESTAMP(6) THEN 1
        ELSE -1 END AS acceptanceVerified
    FROM skipper_campaign_reply_attempts
    WHERE BINARY incomingId = BINARY ${b.incomingId}
    LIMIT 2 FOR UPDATE
  `);
  const value = row(rows);
  matchesBinding(value,b);
  if (own(value,"status") !== status || parseSkipperDatabaseInteger(own(value,"recordedVerified")) !== 1 ||
      parseSkipperDatabaseInteger(own(value,"acceptanceVerified")) !== (accepted?1:0) ||
      own(value,"acceptedProviderMessageId") !== (accepted?.id??null) ||
      own(value,"acceptedProviderThreadId") !== (accepted?.threadId??null)) reject();
}

/** Record a never-reusable intent before any provider request. The caller
 * cannot supply a subject, recipient, bytes, attempt ID, or message digest.
 * A generated draft from this process is required and every binding is
 * independently rechecked against the locked persisted claim. An uncertain
 * commit is a durable hold, never permission to try again. */
export async function recordSkipperCampaignReplyAttempt(
  claim: Claim, draft: unknown, parentSignal?: AbortSignal
): Promise<CampaignReplyAttemptReceipt> {
  parentSignal?.throwIfAborted();
  if (!enabled() || !isSkipperGeneratedCampaignReplyDraft(draft) ||
      !claim || !Object.isFrozen(claim) || claim.commitConfirmed !== true ||
      draft.claimId !== claim.claimId || draft.incomingId !== claim.incomingId ||
      draft.executionRunId !== claim.executionRunId || draft.memberId !== claim.memberId ||
      draft.providerMessageId !== claim.providerMessageId || draft.providerThreadId !== claim.providerThreadId ||
      draft.persistedAuthorityRevalidated !== true || draft.transmissionAuthorized !== false ||
      !digest.test(draft.authorityFingerprint) || !digest.test(draft.contentDigest)) return reject();
  const databaseBinding = captureCampaignDatabaseBinding();
  const deadline = AbortSignal.timeout(30000);
  const signal = parentSignal ? AbortSignal.any([parentSignal,deadline]) : deadline;
  if (draft.specialistEvidence) await revalidateSkipperCampaignSpecialistEvidence(claim,draft.specialistEvidence,signal);
  signal.throwIfAborted();
  if (!enabled() || !campaignDatabaseBindingIsCurrent(databaseBinding)) return reject();
  const request = buildSkipperCampaignReplyAttemptRequest(draft);
  const binding = await withLockedSkipperCampaignReplyContent(claim,async (tx,verified,assertClaimCurrent)=>{
    function current() {
      assertClaimCurrent();
      signal.throwIfAborted();
      if (!enabled() || !campaignDatabaseBindingIsCurrent(databaseBinding)) reject();
    }
    current();
    const {content,grant} = verified;
    if (requestsSkipperCampaignReplySuppression(content.subject,content.bodyText) ||
        draft.recipientEmail !== content.senderEmail || draft.originalSubject !== content.subject ||
        draft.internetMessageId !== content.internetMessageId ||
        draft.authorityFingerprint !== grant.requestFingerprint ||
        draft.contentDigest !== hash(JSON.stringify([content.subject,content.bodyText])) ||
        grant.specialistConsultationRequired !== Boolean(draft.specialistEvidence) ||
        !digest.test(verified.incomingCiphertextDigest) ||
        !providerId.test(verified.originalProviderMessageId) ||
        verified.originalProviderMessageId === claim.providerMessageId) return reject();
    const attemptId = randomUUID();
    if (!isSkipperAuthorityGeneration(attemptId) ||
        [claim.claimId,claim.executionRunId,claim.campaignRequestId,claim.authorityGeneration].includes(attemptId)) return reject();
    const b:Binding = Object.freeze({
      incomingId:claim.incomingId,attemptId,claimId:claim.claimId,executionRunId:claim.executionRunId,
      campaignRequestId:claim.campaignRequestId,authorityGeneration:claim.authorityGeneration,
      authorizedBy:claim.authorizedBy,memberId:claim.memberId,mailboxKey:claim.mailboxKey,agentId:claim.agentId,
      incomingProviderMessageId:claim.providerMessageId,originalProviderMessageId:verified.originalProviderMessageId,
      providerThreadId:claim.providerThreadId,authorityFingerprint:grant.requestFingerprint,
      recipientDigest:hash(content.senderEmail),incomingCiphertextDigest:verified.incomingCiphertextDigest,
      contentDigest:draft.contentDigest,messageDigest:request.messageDigest,
      specialistDigest:draft.specialistEvidence?hash(JSON.stringify(draft.specialistEvidence)):null,journalVersion:1,
    });
    // INSERT only. Unique incoming, claim and attempt constraints and the
    // global reconciliation hold prohibit reusing an existing intent.
    const [inserted] = await tx.execute(sql`
      INSERT INTO skipper_campaign_reply_attempts (
        incomingId, attemptId, claimId, executionRunId, campaignRequestId, authorityGeneration,
        authorizedBy, memberId, mailboxKey, agentId, incomingProviderMessageId, originalProviderMessageId,
        providerThreadId, authorityFingerprint, recipientDigest, incomingCiphertextDigest, contentDigest,
        messageDigest, specialistDigest, journalVersion, status, recordedAt
      ) VALUES (
        ${b.incomingId},${b.attemptId},${b.claimId},${b.executionRunId},${b.campaignRequestId},${b.authorityGeneration},
        ${b.authorizedBy},${b.memberId},${b.mailboxKey},${b.agentId},${b.incomingProviderMessageId},${b.originalProviderMessageId},
        ${b.providerThreadId},${b.authorityFingerprint},${b.recipientDigest},${b.incomingCiphertextDigest},${b.contentDigest},
        ${b.messageDigest},${b.specialistDigest},1,'intent_recorded',UTC_TIMESTAMP(6)
      )
    `);
    current();
    oneMutation(inserted);
    await inspectAttempt(tx,b,"intent_recorded");
    current();
    return b;
  },signal);
  signal.throwIfAborted();
  if (!enabled() || !campaignDatabaseBindingIsCurrent(databaseBinding)) return reject();
  const receipt = Object.freeze({...binding,...restricted,status:"intent_recorded" as const,commitConfirmed:true as const});
  fresh.set(receipt,databaseBinding);
  return receipt;
}

/** INTERNAL accounting only, for a positive HTTP provider response received
 * by the private single-dispatch coordinator below. Syntactically valid
 * IDs alone are not evidence of a successful provider call. Never expose
 * through a request/API. The committed attempt must originate in this
 * process, and accounting itself can never cause a provider request.
 * Revocation/expiry after delivery must not erase positive acceptance. */
async function accountSkipperCampaignReplyAcceptance(
  attempt: unknown, provider: unknown
) {
  if (!attempt || typeof attempt !== "object" || !fresh.has(attempt) ||
      !provider || typeof provider !== "object" || Array.isArray(provider) ||
      Reflect.ownKeys(provider).length !== 2) return reject();
  const receipt = attempt as CampaignReplyAttemptReceipt;
  const id = own(provider,"id"), threadId = own(provider,"threadId");
  if (typeof id !== "string" || !providerId.test(id) ||
      id === receipt.incomingProviderMessageId || id === receipt.originalProviderMessageId ||
      threadId !== receipt.providerThreadId) return reject();
  const accepted = Object.freeze({id,threadId});
  // An accounting error or uncertain commit requires human reconciliation.
  // Consume the process receipt before the first asynchronous boundary.
  const databaseBinding = fresh.get(receipt);
  fresh.delete(receipt);
  if (databaseBinding === undefined) return reject();
  const b = bindingFromReceipt(receipt);
  const signal = AbortSignal.timeout(10000);
  const current = () => {
    signal.throwIfAborted();
    if (!campaignDatabaseBindingIsCurrent(databaseBinding)) return reject();
  };
  current();
  const observed:{result?:object} = {};
  const outcome = await withSkipperCommercialDb(db=>db.transaction(async tx=>{
    const fence = await inspectLockedSkipperCampaignIncomingExecutionFence(tx,b.executionRunId,"incoming_replies",signal);
    current();
    if (!fence || !Object.isFrozen(fence) || fence.runId !== b.executionRunId || fence.stage !== "incoming_replies" ||
        fence.ownershipVerified !== true || fence.schedulerLockedInTransaction !== true ||
        fence.commitConfirmed !== false || fence.transmissionAuthorized !== false) return reject();
    await inspectAttempt(tx,b,"intent_recorded");
    current();
    // Confirm the historical linkage, not current consent or standing authority.
    const [queue] = await tx.execute(sql`
      SELECT q.incomingId, q.claimId, q.executionRunId
      FROM skipper_campaign_reply_queue q
      INNER JOIN skipper_campaign_incoming_correspondence i
        ON BINARY i.id = BINARY q.incomingId
      INNER JOIN skipper_campaign_recipients r
        ON BINARY r.requestId = BINARY q.campaignRequestId AND r.memberId = q.memberId
      INNER JOIN skipper_campaign_scopes s
        ON BINARY s.requestId = BINARY r.requestId AND s.adminUserId = q.authorizedBy
      INNER JOIN skipper_governance_requests g ON BINARY g.requestId = BINARY s.requestId
      INNER JOIN skipper_campaign_authority_bindings ab
        ON BINARY ab.requestId = BINARY s.requestId AND BINARY ab.authorityGeneration = BINARY q.authorityGeneration
      INNER JOIN skipper_campaign_reply_attempts j
        ON BINARY j.incomingId = BINARY q.incomingId
      WHERE BINARY q.incomingId = BINARY ${b.incomingId}
        AND BINARY q.claimId = BINARY ${b.claimId}
        AND BINARY q.executionRunId = BINARY ${b.executionRunId}
        AND BINARY q.campaignRequestId = BINARY ${b.campaignRequestId}
        AND BINARY q.authorityGeneration = BINARY ${b.authorityGeneration}
        AND BINARY q.mailboxKey = BINARY ${b.mailboxKey}
        AND BINARY q.agentId = BINARY ${b.agentId}
        AND BINARY q.providerMessageId = BINARY ${b.incomingProviderMessageId}
        AND BINARY q.providerThreadId = BINARY ${b.providerThreadId}
        AND q.memberId = ${b.memberId} AND q.authorizedBy = ${b.authorizedBy}
        AND BINARY i.campaignRequestId = BINARY q.campaignRequestId
        AND BINARY i.authorityGeneration = BINARY q.authorityGeneration
        AND BINARY i.mailboxKey = BINARY q.mailboxKey AND BINARY i.agentId = BINARY q.agentId
        AND BINARY i.providerMessageId = BINARY q.providerMessageId
        AND BINARY i.originalProviderMessageId = BINARY ${b.originalProviderMessageId}
        AND BINARY i.providerThreadId = BINARY q.providerThreadId
        AND i.memberId = q.memberId AND i.authorizedBy = q.authorizedBy
        AND i.contentVersion = 1 AND i.encryptionBindingVersion = 1
        AND i.senderAddressMatched = 1 AND i.untrustedContent = 1
        AND BINARY SHA2(i.contentEncrypted,256) = BINARY ${b.incomingCiphertextDigest}
        AND BINARY SHA2(r.recipientEmail,256) = BINARY ${b.recipientDigest}
        AND BINARY s.requestFingerprint = BINARY ${b.authorityFingerprint}
        AND BINARY g.requestFingerprint = BINARY s.requestFingerprint
        AND g.status = 'committed' AND g.action = 'grant' AND g.workflow = 'registration_outreach'
        AND g.adminUserId = q.authorizedBy AND g.auditId IS NOT NULL AND g.resolvedAt IS NOT NULL
        AND s.audience = 'pending_accounts' AND s.repliesEnabled = 1
        AND (
          (s.fingerprintVersion = 2 AND s.specialistConsultationEnabled IS NULL AND j.specialistDigest IS NULL)
          OR (s.fingerprintVersion = 3 AND s.specialistConsultationEnabled = 0 AND j.specialistDigest IS NULL)
          OR (s.fingerprintVersion = 3 AND s.specialistConsultationEnabled = 1 AND j.specialistDigest IS NOT NULL)
        )
        AND NOT EXISTS (
          SELECT 1 FROM skipper_campaign_incoming_correspondence other
          WHERE BINARY other.mailboxKey = BINARY q.mailboxKey
            AND BINARY other.providerMessageId = BINARY ${accepted.id}
        )
        AND NOT EXISTS (
          SELECT 1 FROM skipper_campaign_transmission_attempts original
          WHERE BINARY original.providerMessageId = BINARY ${accepted.id}
        )
        AND BINARY j.attemptId = BINARY ${b.attemptId} AND j.status = 'intent_recorded'
        AND q.status = 'processing' AND q.completedAt IS NULL
        AND q.claimedAt IS NOT NULL AND q.createdAt <= q.claimedAt AND q.claimedAt <= j.recordedAt
      LIMIT 2 FOR UPDATE
    `);
    current();
    const q = row(queue);
    if (own(q,"incomingId") !== b.incomingId || own(q,"claimId") !== b.claimId ||
        own(q,"executionRunId") !== b.executionRunId) return reject();
    const [updated] = await tx.execute(sql`
      UPDATE skipper_campaign_reply_attempts
      SET status = 'provider_accepted', providerAcceptedAt = UTC_TIMESTAMP(6),
        acceptedProviderMessageId = ${accepted.id}, acceptedProviderThreadId = ${accepted.threadId}
      WHERE BINARY incomingId = BINARY ${b.incomingId}
        AND BINARY attemptId = BINARY ${b.attemptId}
        AND BINARY claimId = BINARY ${b.claimId}
        AND BINARY messageDigest = BINARY ${b.messageDigest} AND status = 'intent_recorded'
        AND providerAcceptedAt IS NULL AND acceptedProviderMessageId IS NULL AND acceptedProviderThreadId IS NULL
    `);
    current();
    oneMutation(updated);
    await inspectAttempt(tx,b,"provider_accepted",accepted);
    current();
    const [completed] = await tx.execute(sql`
      UPDATE skipper_campaign_reply_queue q
      SET q.status = 'sent', q.completedAt = UTC_TIMESTAMP(6), q.updatedAt = UTC_TIMESTAMP(6)
      WHERE BINARY q.incomingId = BINARY ${b.incomingId}
        AND BINARY q.claimId = BINARY ${b.claimId}
        AND BINARY q.executionRunId = BINARY ${b.executionRunId}
        AND BINARY q.campaignRequestId = BINARY ${b.campaignRequestId}
        AND BINARY q.authorityGeneration = BINARY ${b.authorityGeneration}
        AND q.memberId = ${b.memberId} AND q.authorizedBy = ${b.authorizedBy}
        AND BINARY q.mailboxKey = BINARY ${b.mailboxKey} AND BINARY q.agentId = BINARY ${b.agentId}
        AND BINARY q.providerMessageId = BINARY ${b.incomingProviderMessageId}
        AND BINARY q.providerThreadId = BINARY ${b.providerThreadId}
        AND q.status = 'processing' AND q.claimedAt IS NOT NULL AND q.completedAt IS NULL
        AND EXISTS (
          SELECT 1 FROM skipper_campaign_reply_attempts j
          WHERE BINARY j.incomingId = BINARY q.incomingId
            AND BINARY j.attemptId = BINARY ${b.attemptId}
            AND BINARY j.claimId = BINARY q.claimId
            AND j.status = 'provider_accepted'
            AND BINARY j.acceptedProviderMessageId = BINARY ${accepted.id}
            AND BINARY j.acceptedProviderThreadId = BINARY q.providerThreadId
            AND q.claimedAt <= j.recordedAt AND j.recordedAt <= j.providerAcceptedAt
            AND j.providerAcceptedAt <= UTC_TIMESTAMP(6)
        )
    `);
    current();
    oneMutation(completed);
    const [confirmed] = await tx.execute(sql`
      SELECT q.incomingId, q.claimId, q.executionRunId, q.status,
        CASE WHEN q.completedAt IS NOT NULL AND q.updatedAt = q.completedAt
          AND q.completedAt >= j.providerAcceptedAt AND q.completedAt <= UTC_TIMESTAMP(6)
          THEN 1 ELSE 0 END AS completionVerified
      FROM skipper_campaign_reply_queue q
      INNER JOIN skipper_campaign_reply_attempts j
        ON BINARY j.incomingId = BINARY q.incomingId AND BINARY j.claimId = BINARY q.claimId
      WHERE BINARY q.incomingId = BINARY ${b.incomingId}
        AND BINARY j.attemptId = BINARY ${b.attemptId}
      LIMIT 2 FOR UPDATE
    `);
    current();
    const final = row(confirmed);
    if (own(final,"incomingId") !== b.incomingId || own(final,"claimId") !== b.claimId ||
        own(final,"executionRunId") !== b.executionRunId || own(final,"status") !== "sent" ||
        parseSkipperDatabaseInteger(own(final,"completionVerified")) !== 1) return reject();
    const result = Object.freeze({...b,...restricted,status:"provider_accepted" as const,
      acceptedProviderMessageId:accepted.id,acceptedProviderThreadId:accepted.threadId,queueStatus:"sent" as const});
    observed.result = result;
    return result;
  }),signal);
  current();
  if (!observed.result || outcome !== observed.result) return reject();
  return Object.freeze({...outcome,commitConfirmed:true as const});
}

function bindingFromReceipt(receipt:CampaignReplyAttemptReceipt):Binding {
  const {status:_status,commitConfirmed:_commit,...rest} = receipt;
  const {transmissionAuthorized:_transmission,replyAuthorized:_reply,notificationAuthorized:_notification,
    ownershipReleaseAllowed:_release,automaticRetryAllowed:_retry,...fields} = rest;
  return Object.freeze(fields);
}

const dispatchFlags = [
  "SKIPPER_CAMPAIGN_REPLY_STAGE_ENABLED",
  "SKIPPER_COMMERCIAL_SCHEDULER_ENABLED",
  "SKIPPER_COMMERCIAL_HTTP_EXECUTION_ENABLED",
  "SKIPPER_AUTOMATIC_REPLY_WORKER_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_DISPATCH_ENABLED",
  "SKIPPER_CORRESPONDENCE_SYNC_ENABLED",
  "SKIPPER_CAMPAIGN_THREAD_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_HEADER_GATEWAY_ENABLED",
] as const;
function dispatchEnabled() {
  return enabled() && campaignRegistrationEnabled() &&
    dispatchFlags.every(flag=>process.env[flag]==="true");
}
const headersToVerify = [
  "From","Reply-To","Sender","To","Cc","Delivered-To","Message-ID","Subject",
  "References","In-Reply-To","Auto-Submitted","Precedence","Return-Path","List-Id",
  "List-Unsubscribe","X-Autoreply","X-Autorespond","X-Auto-Response-Suppress",
  "X-Failed-Recipients","Resent-From","Resent-Sender","Resent-To","Resent-Cc","Resent-Bcc",
] as const;
type Acceptance = Readonly<{id:string;threadId:string}>;

/** Single-dispatch reply gateway. No caller-supplied transport, OAuth token,
 * raw MIME, provider response, URL or previous attempt receipt. A fresh
 * committed intent is mandatory and never reused. All external I/O occurs
 * with dedicated mailbox config and bounded signals. Thread/message
 * consistency is checked immediately before the sole POST, under DB locks.
 * Gmail cannot make thread changes atomic with the send: a new provider
 * message can arrive after the last read. Never retry an uncertain outcome.
 * Scheduler integration is independently gated; no API consumer or live
 * activation without isolated validation and authorization. */
export async function executeSkipperCampaignReplySingleTransmission(
  claim:Claim,draft:unknown,parentSignal?:AbortSignal
) {
  parentSignal?.throwIfAborted();
  if (!dispatchEnabled() || !isSkipperGeneratedCampaignReplyDraft(draft) ||
      !claim || !Object.isFrozen(claim) || claim.commitConfirmed !== true ||
      claim.claimWrittenInTransaction !== true || claim.transmissionAuthorized !== false) return reject();
  const signal = parentSignal
    ? AbortSignal.any([parentSignal,AbortSignal.timeout(90000)])
    : AbortSignal.timeout(90000);
  const guard = createSkipperCampaignReplyMailboxGuard(signal);
  if (!guard) return reject();
  const mailbox = getSkipperGoogleConfig().mailbox.trim().toLowerCase();
  const mailboxGuard = guard;
  const databaseBinding = captureCampaignDatabaseBinding();
  const current = () => {
    signal.throwIfAborted();
    if (!dispatchEnabled() || !campaignDatabaseBindingIsCurrent(databaseBinding)) return reject();
    mailboxGuard.assertIdentity(claim.mailboxKey,claim.agentId);
  };
  current();
  // This also revalidates grant, recipient and specialist before consuming
  // the unique intent. No provider token or metadata requested beforehand.
  const attempt = await recordSkipperCampaignReplyAttempt(claim,draft,signal);
  current();
  if (!fresh.has(attempt) || !Object.isFrozen(attempt) || attempt.commitConfirmed !== true ||
      attempt.status !== "intent_recorded") return reject();
  const b = bindingFromReceipt(attempt);
  const request = buildSkipperCampaignReplyAttemptRequest(draft);
  if (request.messageDigest !== b.messageDigest) return reject();
  const intent = Object.freeze({incomingId:b.incomingId,attemptId:b.attemptId,claimId:b.claimId,
    executionRunId:b.executionRunId,messageDigest:b.messageDigest});
  const state:{started:boolean;acceptance?:Acceptance;entered:boolean}={started:false,entered:false};
  let boundaryFailed = false;
  try {
    const token = await getValidSkipperGoogleAccessToken(signal);
    current();
    if (typeof token !== "string" || token.length === 0 || token.length > 16384 ||
        /[\s\x00-\x1f\x7f]/.test(token)) return reject();
    const auth = "Bearer " + token;
    async function metadata(url:string|URL,scopeSignal:AbortSignal,assertCurrent:()=>void,maxBytes:number){
      assertCurrent();
      const providerSignal = AbortSignal.any([scopeSignal,AbortSignal.timeout(10000)]);
      providerSignal.throwIfAborted();
      const response = await fetch(url,{method:"GET",headers:{Authorization:auth,Accept:"application/json"},
        cache:"no-store",redirect:"error",signal:providerSignal});
      try {
        const result = await readSkipperBoundedJson(response,maxBytes,providerSignal);
        assertCurrent();
        return result;
      } catch {
        if (response.body && !response.body.locked) void response.body.cancel().catch(()=>{});
        return reject();
      }
    }
    // Confirm the specific authenticated mailbox before taking the final
    // locks. OAuth helper also uses the dedicated mailbox, never fallback.
    const profile = await metadata("https://gmail.googleapis.com/gmail/v1/users/me/profile",signal,current,65536);
    if (typeof own(profile,"emailAddress") !== "string" ||
        (own(profile,"emailAddress") as string).trim().toLowerCase() !== mailbox) return reject();

    await withLockedSkipperCampaignReplyDispatch(claim,intent,async(tx,verified,assertClaimCurrent,lockedSignal)=>{
      if (state.entered) return reject();
      state.entered=true;
      const check = () => {current();assertClaimCurrent();lockedSignal.throwIfAborted();};
      check();
      await inspectAttempt(tx,b,"intent_recorded");
      check();
      const {content,grant}=verified;
      if (requestsSkipperCampaignReplySuppression(content.subject,content.bodyText) ||
          content.senderEmail !== draft.recipientEmail || content.recipientMailbox !== mailbox ||
          content.internetMessageId !== draft.internetMessageId || content.subject !== draft.originalSubject ||
          content.id !== b.incomingId || content.providerMessageId !== b.incomingProviderMessageId ||
          content.providerThreadId !== b.providerThreadId ||
          hash(content.senderEmail) !== b.recipientDigest ||
          hash(JSON.stringify([content.subject,content.bodyText])) !== b.contentDigest ||
          verified.incomingCiphertextDigest !== b.incomingCiphertextDigest ||
          verified.originalProviderMessageId !== b.originalProviderMessageId ||
          grant.requestFingerprint !== b.authorityFingerprint ||
          grant.specialistConsultationRequired !== Boolean(draft.specialistEvidence) ||
          (draft.specialistEvidence ? hash(JSON.stringify(draft.specialistEvidence)) : null) !== b.specialistDigest ||
          buildSkipperCampaignReplyAttemptRequest(draft).messageDigest !== b.messageDigest) return reject();

      // Recheck the approved specialist under this same transaction, not
      // through the generic recovery path (which must hold on our intent).
      const specialistCurrent = draft.specialistEvidence
        ? await revalidateLockedSkipperCampaignSpecialistEvidence(tx,claim,draft.specialistEvidence,
            {content,authorityFingerprint:grant.requestFingerprint},lockedSignal)
        : undefined;
      const finalCheck = () => {check();specialistCurrent?.();};
      finalCheck();
      const expected = Object.freeze({reservationId:verified.outboundReservationId,
        providerMessageId:b.originalProviderMessageId,providerThreadId:b.providerThreadId,
        providerAcceptedAtMs:verified.providerAcceptedAtMs,recipientEmail:content.senderEmail,
        memberId:b.memberId,campaignRequestId:b.campaignRequestId,authorityGeneration:b.authorityGeneration});

      // Metadata only. Verify the exact incoming sender, subject and RFC
      // Message-ID with the existing conservative identity validator.
      const messageUrl = new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages/"+encodeURIComponent(b.incomingProviderMessageId));
      messageUrl.searchParams.set("format","metadata");
      messageUrl.searchParams.set("fields","id,threadId,internalDate,labelIds,payload(headers(name,value))");
      for(const name of headersToVerify)messageUrl.searchParams.append("metadataHeaders",name);
      const header = await metadata(messageUrl,lockedSignal,finalCheck,262144);

      // Last provider read: any later (or ambiguously simultaneous) message
      // in this thread, including a manual reply, makes this draft stale.
      const threadUrl = new URL("https://gmail.googleapis.com/gmail/v1/users/me/threads/"+encodeURIComponent(b.providerThreadId));
      threadUrl.searchParams.set("format","metadata");
      threadUrl.searchParams.set("fields","id,messages(id,threadId,internalDate,labelIds)");
      const thread = await metadata(threadUrl,lockedSignal,finalCheck,262144);
      const threadEvidence = validateSkipperCampaignThreadMetadata(thread,expected);
      if (!threadEvidence) return reject();
      const messages = own(thread,"messages");
      if (!Array.isArray(messages) || messages.some(m=>own(m,"id")!==b.incomingProviderMessageId &&
          Number(own(m,"internalDate")) >= content.receivedAtMs)) return reject();
      const identity = validateSkipperCampaignMessageIdentity(header,expected,threadEvidence,b.incomingProviderMessageId,mailbox);
      if (!identity || identity.senderEmail !== content.senderEmail ||
          identity.recipientMailbox !== mailbox || identity.internetMessageId !== content.internetMessageId ||
          identity.internalDateMs !== content.receivedAtMs ||
          identity.subjectDigest !== deriveSkipperCampaignSubjectDigest(content.subject)) return reject();
      finalCheck();

      const providerSignal = AbortSignal.any([lockedSignal,AbortSignal.timeout(15000)]);
      if (state.started) return reject();
      providerSignal.throwIfAborted();
      state.started=true;
      const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send",{
        method:"POST",headers:{Authorization:auth,"Content-Type":"application/json"},
        body:request.body,cache:"no-store",redirect:"error",signal:providerSignal,
      });
      // Only a bounded positive HTTP response with a fresh provider ID on
      // the exact thread is accepted; accounting must survive later revocation.
      let payload:unknown;
      try {
        payload = await readSkipperBoundedJson(response,65536,providerSignal);
      } catch {
        if (response.body && !response.body.locked) void response.body.cancel().catch(()=>{});
        return reject();
      }
      const id = own(payload,"id"), threadId=own(payload,"threadId");
      if (typeof id !== "string" || !providerId.test(id) || id === b.incomingProviderMessageId ||
          id === b.originalProviderMessageId || messages.some(m=>own(m,"id")===id) ||
          threadId !== b.providerThreadId) return reject();
      state.acceptance=Object.freeze({id,threadId});
      finalCheck();
      return Object.freeze({dispatchBoundaryConfirmed:true as const});
    },signal);
  } catch {
    boundaryFailed=true;
  }
  if (!state.started || !state.acceptance) {
    fresh.delete(attempt);
    throw new Error("CAMPAIGN_REPLY_PROVIDER_RECONCILIATION_REQUIRED");
  }
  // Never pass cancellation to positive accounting. It is a distinct
  // bounded transaction, not another provider invocation.
  let accounted:Awaited<ReturnType<typeof accountSkipperCampaignReplyAcceptance>>;
  try {
    // Never account against a newly substituted database configuration.
    if (!campaignDatabaseBindingIsCurrent(databaseBinding)) return reject();
    accounted = await accountSkipperCampaignReplyAcceptance(attempt,state.acceptance);
  }catch{
    throw new Error("CAMPAIGN_REPLY_PROVIDER_ACCOUNTING_REQUIRED");
  }
  if (boundaryFailed) throw new Error("CAMPAIGN_REPLY_PROVIDER_BOUNDARY_REVIEW_REQUIRED");
  current();
  return accounted;
}
