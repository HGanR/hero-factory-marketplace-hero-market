
import {
  captureCampaignDatabaseBinding,
  campaignDatabaseBindingIsCurrent,
} from "./skipper-campaign-database-binding";
import "server-only";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { withSkipperCorrespondenceDb } from "./skipper-correspondence-db";
import { withSkipperCommercialDb } from "./skipper-commercial-db";
import { isSkipperAuthorityGeneration } from "./skipper-authority-generation";
import { createSkipperCampaignReplyMailboxGuard } from "./skipper-campaign-reply-mailbox";
import { getSkipperGoogleConfig } from "./skipper-google-config";
import { inspectLockedSkipperCampaignReplyRecipient } from "./skipper-campaign-reply-recipient";
import { inspectLockedSkipperCampaignAttemptReconciliation, inspectLockedSkipperCampaignReplyDispatchReconciliation, type CampaignReplyOwnIntent } from "./skipper-campaign-attempt-reconciliation";
import { normalizeSkipperCampaignIncomingBinding } from "./skipper-campaign-incoming-encryption-binding";
import { decryptSkipperCampaignIncomingContent } from "./skipper-campaign-incoming-content-envelope";
import { inspectLockedSkipperCampaignReplyGrant } from "./skipper-campaign-reply-grant-evidence";
import { parseSkipperDatabaseInteger } from "./skipper-database-integer";
import type { claimSkipperCampaignReply } from "./skipper-campaign-reply-claim-execution";

export type CampaignReplyCommittedClaim = NonNullable<Awaited<ReturnType<typeof claimSkipperCampaignReply>>>;
type Claim = CampaignReplyCommittedClaim;
type Tx = Parameters<typeof inspectLockedSkipperCampaignReplyRecipient>[0];
type Verified = Readonly<{
  content: ReturnType<typeof decryptSkipperCampaignIncomingContent>;
  grant: Awaited<ReturnType<typeof inspectLockedSkipperCampaignReplyGrant>>;
  expiresAt: number;
  incomingCiphertextDigest: string;
  originalProviderMessageId: string;
  outboundReservationId: string;
  providerAcceptedAtMs: number;
}>;
const flags = [
  "SKIPPER_CAMPAIGN_REPLY_CONTENT_RECOVERY_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_CLAIM_EXECUTION_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_MAILBOX_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_SCOPE_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_RECIPIENT_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_OWNERSHIP_ENABLED",
] as const;
const enabled = () => flags.every(flag => process.env[flag] === "true");
function reject(): never { throw new Error("CAMPAIGN_REPLY_CONTENT_UNCONFIRMED"); }
function own(row: unknown, key: string): unknown {
  if (!row || typeof row !== "object") return reject();
  const d = Object.getOwnPropertyDescriptor(row,key);
  if (!d || !Object.prototype.hasOwnProperty.call(d,"value")) return reject();
  return d.value;
}

/** Internal server-only transaction boundary. Independently revalidate the
 * current grant, recipient, ownership, claim and encrypted message. The
 * completion callback is trusted server code, not a request parameter.
 * It must use only this transaction; never call the AI/mail provider here.
 * No plaintext is logged or persisted by this reader.
 * The result is not returned until the exact transaction result commits.
 */
export async function withLockedSkipperCampaignReplyContent<T extends object>(
  claim: Claim,
  complete: (tx: Tx, verified: Verified, assertCurrent: () => void) => Promise<T>,
  parentSignal?: AbortSignal
): Promise<T> {
  return withContent(claim,complete,parentSignal);
}

/** Internal dispatch-only boundary. All normal recovery checks remain
 * unchanged, but the explicitly bound, independently locked own intent
 * may be excluded from the global unresolved inspection. Provider I/O
 * is bounded by the SAME signal as the DB transport/locks. Only trusted
 * single-dispatch code may invoke this; never a route or user callback. */
export async function withLockedSkipperCampaignReplyDispatch<T extends object>(
  claim: Claim, ownIntent: CampaignReplyOwnIntent,
  complete: (tx: Tx, verified: Verified, assertCurrent: () => void, signal:AbortSignal) => Promise<T>,
  signal: AbortSignal
): Promise<T> {
  if (!ownIntent || !Object.isFrozen(ownIntent) || ownIntent.incomingId !== claim.incomingId ||
      ownIntent.claimId !== claim.claimId || ownIntent.executionRunId !== claim.executionRunId ||
      process.env.SKIPPER_CAMPAIGN_REPLY_DISPATCH_ENABLED !== "true") return reject();
  return withContent(claim,complete,signal,ownIntent);
}

async function withContent<T extends object>(
  claim:Claim,
  complete:(tx:Tx,verified:Verified,assertCurrent:()=>void,signal:AbortSignal)=>Promise<T>,
  parentSignal?:AbortSignal,ownIntent?:CampaignReplyOwnIntent
):Promise<T> {
  parentSignal?.throwIfAborted();
  if (!enabled() || !claim || !Object.isFrozen(claim) ||
      claim.commitConfirmed !== true || claim.claimWrittenInTransaction !== true ||
      claim.transmissionAuthorized !== false ||
      !isSkipperAuthorityGeneration(claim.executionRunId) ||
      !isSkipperAuthorityGeneration(claim.claimId) ||
      !/^[a-f0-9]{64}$/.test(claim.incomingId)) return reject();
  const admin = (process.env.ADMIN_USERNAME ?? "").trim();
  if (!admin) return reject();
  const databaseBinding = captureCampaignDatabaseBinding();
  const deadline = AbortSignal.timeout(ownIntent ? 45000 : 10000);
  const signal = parentSignal ? AbortSignal.any([parentSignal,deadline]) : deadline;
  const guard = createSkipperCampaignReplyMailboxGuard(signal);
  if (!guard) return reject();
  const mailbox = getSkipperGoogleConfig().mailbox.trim().toLowerCase();
  guard.assertIdentity(claim.mailboxKey,claim.agentId);
  if (createHash("sha256").update(mailbox,"utf8").digest("hex") !== claim.mailboxKey) return reject();
  let expiresAt: number | undefined;
  function current() {
    signal.throwIfAborted();
    if (!enabled() || !campaignDatabaseBindingIsCurrent(databaseBinding) || (ownIntent && process.env.SKIPPER_CAMPAIGN_REPLY_DISPATCH_ENABLED !== "true") ||
        (process.env.ADMIN_USERNAME ?? "").trim() !== admin ||
        (expiresAt !== undefined && expiresAt <= Math.floor(Date.now()/1000))) reject();
    guard!.assertIdentity(claim.mailboxKey,claim.agentId);
  }
  const observed: {receipt?: T} = {};
  current();
  const run = async (tx:Tx) => {
    current();
    const recipient = await inspectLockedSkipperCampaignReplyRecipient(tx,claim.executionRunId,claim.incomingId,signal);
    current();
    if (!recipient || !Object.isFrozen(recipient) ||
        recipient.recipientVerified !== true || recipient.messageOwnershipVerified !== true ||
        recipient.commitConfirmed !== false) return reject();
    const scope = recipient.replyScope.scope;
    const owner = recipient.ownership.ownership;
    if (scope.stage !== "incoming_replies" || scope.repliesEnabled !== true ||
        scope.campaignRunId !== claim.executionRunId ||
        scope.campaignRequestId !== claim.campaignRequestId ||
        scope.authorityGeneration !== claim.authorityGeneration ||
        scope.authorizedBy !== claim.authorizedBy ||
        recipient.memberId !== claim.memberId || recipient.incomingId !== claim.incomingId ||
        owner.ownerRecordId !== claim.incomingId || owner.ownerKind !== "campaign" ||
        owner.campaignRequestId !== claim.campaignRequestId ||
        owner.mailboxKey !== claim.mailboxKey || owner.agentId !== claim.agentId ||
        owner.providerMessageId !== claim.providerMessageId ||
        owner.providerThreadId !== claim.providerThreadId) return reject();
    expiresAt = scope.expiresAt;
    current();
    const reconciliation = ownIntent
      ? await inspectLockedSkipperCampaignReplyDispatchReconciliation(tx,claim.executionRunId,ownIntent,signal)
      : await inspectLockedSkipperCampaignAttemptReconciliation(tx,claim.executionRunId,signal);
    current();
    if (!Object.isFrozen(reconciliation) || reconciliation.runId !== claim.executionRunId ||
        reconciliation.ownershipVerified !== true || reconciliation.schedulerLockedInTransaction !== true ||
        reconciliation.unresolvedAttemptsPresent !== false || reconciliation.transmissionAuthorized !== false) return reject();
    const grant = await inspectLockedSkipperCampaignReplyGrant(tx,scope,signal);
    current();
    if (!Object.isFrozen(grant) || grant.grantVerified !== true || grant.transmissionAuthorized !== false ||
        !/^[a-f0-9]{64}$/.test(grant.requestFingerprint) || typeof grant.specialistConsultationRequired !== "boolean") return reject();
    const [rows] = await tx.execute(sql`
      SELECT i.id, i.mailboxKey, i.agentId, i.campaignRequestId, i.authorityGeneration,
        i.incomingRunId, i.outboundReservationId, i.registrationAttemptId,
        i.authorizedBy, i.memberId, i.providerMessageId, i.providerThreadId,
        i.originalProviderMessageId, i.receivedAtMs, i.providerAcceptedAtMs, i.contentEncrypted
      FROM skipper_campaign_reply_queue q
      JOIN skipper_campaign_incoming_correspondence i
        ON BINARY i.id = BINARY q.incomingId
        AND BINARY i.mailboxKey = BINARY q.mailboxKey
        AND BINARY i.agentId = BINARY q.agentId
        AND BINARY i.campaignRequestId = BINARY q.campaignRequestId
        AND BINARY i.authorityGeneration = BINARY q.authorityGeneration
        AND BINARY i.providerMessageId = BINARY q.providerMessageId
        AND BINARY i.providerThreadId = BINARY q.providerThreadId
        AND i.memberId = q.memberId AND i.authorizedBy = q.authorizedBy
      WHERE BINARY q.incomingId = BINARY ${claim.incomingId}
        AND BINARY q.claimId = BINARY ${claim.claimId}
        AND BINARY q.executionRunId = BINARY ${claim.executionRunId}
        AND BINARY q.campaignRequestId = BINARY ${claim.campaignRequestId}
        AND BINARY q.authorityGeneration = BINARY ${claim.authorityGeneration}
        AND q.status = 'processing' AND q.claimedAt IS NOT NULL AND q.completedAt IS NULL
        AND i.encryptionBindingVersion = 1 AND i.contentVersion = 1
        AND i.senderAddressMatched = 1 AND i.cryptographicAuthenticationVerified = 0
        AND i.untrustedContent = 1
        AND UTC_TIMESTAMP(6) < FROM_UNIXTIME(${scope.expiresAt})
      LIMIT 2 FOR UPDATE
    `);
    current();
    if (!Array.isArray(rows) || rows.length !== 1) return reject();
    const row = rows[0];
    const binding = normalizeSkipperCampaignIncomingBinding({
      ...Object.fromEntries(["id","mailboxKey","agentId","campaignRequestId","authorityGeneration",
        "incomingRunId","outboundReservationId","registrationAttemptId","providerMessageId",
        "providerThreadId","originalProviderMessageId"].map(k=>[k,own(row,k)])),
      ...Object.fromEntries(["authorizedBy","memberId","receivedAtMs","providerAcceptedAtMs"].map(k=>[k,parseSkipperDatabaseInteger(own(row,k))])),
    });
    if (!binding || binding.id !== claim.incomingId || binding.mailboxKey !== claim.mailboxKey ||
        binding.agentId !== claim.agentId || binding.campaignRequestId !== claim.campaignRequestId ||
        binding.authorityGeneration !== claim.authorityGeneration || binding.authorizedBy !== claim.authorizedBy ||
        binding.memberId !== claim.memberId || binding.providerMessageId !== claim.providerMessageId ||
        binding.providerThreadId !== claim.providerThreadId || binding.receivedAtMs !== recipient.receivedAtMs ||
        binding.providerAcceptedAtMs !== recipient.providerAcceptedAtMs) return reject();
    current();
    const ciphertext = own(row,"contentEncrypted");
    if (typeof ciphertext !== "string") return reject();
    const content = decryptSkipperCampaignIncomingContent(binding,ciphertext,recipient.recipientEmail,mailbox);
    current();
    if (!Object.isFrozen(content) || content.id !== claim.incomingId ||
        content.authenticatedDecryptionConfirmed !== true || content.untrustedContent !== true ||
        content.senderEmail !== recipient.recipientEmail || content.recipientMailbox !== mailbox ||
        content.providerMessageId !== claim.providerMessageId || content.providerThreadId !== claim.providerThreadId ||
        content.receivedAtMs !== binding.receivedAtMs || content.replyAuthorized !== false ||
        content.transmissionAuthorized !== false || content.notificationAuthorized !== false) return reject();
    const verified = Object.freeze({content,grant,expiresAt:scope.expiresAt,
      incomingCiphertextDigest:createHash("sha256").update(ciphertext,"utf8").digest("hex"),
      originalProviderMessageId:binding.originalProviderMessageId,
      outboundReservationId:binding.outboundReservationId,providerAcceptedAtMs:binding.providerAcceptedAtMs});
    const receipt = await complete(tx,verified,current,signal);
    current();
    if (!receipt || !Object.isFrozen(receipt)) return reject();
    observed.receipt = receipt;
    return receipt;
  };
  const result = ownIntent
    ? await withSkipperCorrespondenceDb(signal,db=>db.transaction(run))
    : await withSkipperCommercialDb(db=>db.transaction(run),signal);
  current();
  if (!observed.receipt || result !== observed.receipt) return reject();
  return result;
}
