import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { withLockedSkipperCampaignReplyContent, type CampaignReplyCommittedClaim } from "./skipper-campaign-reply-locked-content";
import { isSkipperGeneratedCampaignReplyDraft, type CampaignGeneratedReplyDraft } from "./skipper-campaign-reply-draft";
import { revalidateSkipperCampaignSpecialistEvidence } from "./skipper-campaign-specialist-consultation";
import { requestsSkipperCampaignReplySuppression } from "./skipper-correspondence-suppression";
import { buildSkipperThreadedReply } from "./skipper-threaded-reply-mime";
import { isSkipperAuthorityGeneration } from "./skipper-authority-generation";
import { parseSkipperDatabaseInteger } from "./skipper-database-integer";
import { withSkipperCommercialDb } from "./skipper-commercial-db";
import { inspectLockedSkipperCampaignIncomingExecutionFence } from "./skipper-campaign-incoming-execution-fence";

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
const fresh = new WeakSet<object>();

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
  const deadline = AbortSignal.timeout(30000);
  const signal = parentSignal ? AbortSignal.any([parentSignal,deadline]) : deadline;
  if (draft.specialistEvidence) await revalidateSkipperCampaignSpecialistEvidence(claim,draft.specialistEvidence,signal);
  signal.throwIfAborted();
  if (!enabled()) return reject();
  const request = buildSkipperCampaignReplyAttemptRequest(draft);
  const binding = await withLockedSkipperCampaignReplyContent(claim,async (tx,verified,assertClaimCurrent)=>{
    function current() {
      assertClaimCurrent();
      signal.throwIfAborted();
      if (!enabled()) reject();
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
  if (!enabled()) return reject();
  const receipt = Object.freeze({...binding,...restricted,status:"intent_recorded" as const,commitConfirmed:true as const});
  fresh.add(receipt);
  return receipt;
}

/** INTERNAL accounting only, for a positive HTTP provider response received
 * by the future trusted single-dispatch coordinator. Syntactically valid
 * IDs alone are not evidence of a successful provider call. Never expose
 * through a request/API. The committed attempt must originate in this
 * process, and accounting itself can never cause a provider request.
 * Revocation/expiry after delivery must not erase positive acceptance. */
export async function accountSkipperCampaignReplyAcceptance(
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
  fresh.delete(receipt);
  // Extract only the persisted binding, not capability flags/status.
  const {status:_status,commitConfirmed:_commit,...rest} = receipt;
  const {transmissionAuthorized:_transmission,replyAuthorized:_reply,notificationAuthorized:_notification,
    ownershipReleaseAllowed:_release,automaticRetryAllowed:_retry,...fields} = rest;
  const b:Binding = Object.freeze(fields);
  const signal = AbortSignal.timeout(10000);
  const observed:{result?:object} = {};
  const outcome = await withSkipperCommercialDb(db=>db.transaction(async tx=>{
    const fence = await inspectLockedSkipperCampaignIncomingExecutionFence(tx,b.executionRunId,"incoming_replies",signal);
    signal.throwIfAborted();
    if (!fence || !Object.isFrozen(fence) || fence.runId !== b.executionRunId || fence.stage !== "incoming_replies" ||
        fence.ownershipVerified !== true || fence.schedulerLockedInTransaction !== true ||
        fence.commitConfirmed !== false || fence.transmissionAuthorized !== false) return reject();
    await inspectAttempt(tx,b,"intent_recorded");
    signal.throwIfAborted();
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
        AND BINARY j.attemptId = BINARY ${b.attemptId} AND j.status = 'intent_recorded'
        AND q.status = 'processing' AND q.completedAt IS NULL
        AND q.claimedAt IS NOT NULL AND q.createdAt <= q.claimedAt AND q.claimedAt <= j.recordedAt
      LIMIT 2 FOR UPDATE
    `);
    signal.throwIfAborted();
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
    signal.throwIfAborted();
    oneMutation(updated);
    await inspectAttempt(tx,b,"provider_accepted",accepted);
    signal.throwIfAborted();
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
    signal.throwIfAborted();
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
    signal.throwIfAborted();
    const final = row(confirmed);
    if (own(final,"incomingId") !== b.incomingId || own(final,"claimId") !== b.claimId ||
        own(final,"executionRunId") !== b.executionRunId || own(final,"status") !== "sent" ||
        parseSkipperDatabaseInteger(own(final,"completionVerified")) !== 1) return reject();
    const result = Object.freeze({...b,...restricted,status:"provider_accepted" as const,
      acceptedProviderMessageId:accepted.id,acceptedProviderThreadId:accepted.threadId,queueStatus:"sent" as const});
    observed.result = result;
    return result;
  }),signal);
  signal.throwIfAborted();
  if (!observed.result || outcome !== observed.result) return reject();
  return Object.freeze({...outcome,commitConfirmed:true as const});
}
