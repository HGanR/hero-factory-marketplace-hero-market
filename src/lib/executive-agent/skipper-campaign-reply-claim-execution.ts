
import {
  captureCampaignDatabaseBinding,
  campaignDatabaseBindingIsCurrent,
} from "./skipper-campaign-database-binding";
import "server-only";

import { isSkipperAuthorityGeneration } from "./skipper-authority-generation";
import { withSkipperCommercialDb } from "./skipper-commercial-db";
import { createSkipperCampaignReplyMailboxGuard } from "./skipper-campaign-reply-mailbox";
import { inspectLockedSkipperCampaignReplyCandidates } from "./skipper-campaign-reply-candidates";
import { prepareLockedSkipperCampaignReplyQueueEntry } from "./skipper-campaign-reply-queue-preparation";
import { claimLockedSkipperCampaignReply } from "./skipper-campaign-reply-claim";
import { inspectLockedSkipperCampaignReplyRecipient } from "./skipper-campaign-reply-recipient";
import { sql } from "drizzle-orm";

const flags = [
  "SKIPPER_CAMPAIGN_REPLY_CLAIM_EXECUTION_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_CANDIDATES_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_QUEUE_PREPARATION_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_CLAIM_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_MAILBOX_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_SCOPE_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_RECIPIENT_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_OWNERSHIP_ENABLED",
] as const;

function enabled() {
  return flags.every(flag => process.env[flag] === "true");
}

type CandidatePage = NonNullable<Awaited<ReturnType<typeof inspectLockedSkipperCampaignReplyCandidates>>>;

// The scheduler may bind a previously committed discovery result. Reject a
// changed page before any queue write, rather than switching campaigns or
// selecting a newly substituted candidate during this run.
function samePage(expected: CandidatePage, actual: CandidatePage): boolean {
  if (!Object.isFrozen(expected) || !Object.isFrozen(expected.candidates) ||
      !Object.isFrozen(actual) || !Object.isFrozen(actual.candidates) ||
      expected.candidates.length !== actual.candidates.length) return false;
  for (const key of ["campaignRunId","campaignRequestId","authorityGeneration","authorizedBy","mailboxKey","agentId","hasMore"] as const) {
    if (Object.getOwnPropertyDescriptor(expected,key)?.value !== Object.getOwnPropertyDescriptor(actual,key)?.value) return false;
  }
  return expected.candidates.every((candidate,index) => {
    const other = actual.candidates[index];
    return Object.isFrozen(candidate) && Object.isFrozen(other) &&
      Reflect.ownKeys(candidate).length === Reflect.ownKeys(other).length &&
      Reflect.ownKeys(candidate).every(key => {
        const a = Object.getOwnPropertyDescriptor(candidate,key), b = Object.getOwnPropertyDescriptor(other,key);
        return !!a && !!b && a.enumerable && b.enumerable && "value" in a && "value" in b && Object.is(a.value,b.value);
      });
  });
}

function reject(): never {
  throw new Error("CAMPAIGN_REPLY_COMMITTED_CLAIM_UNCONFIRMED");
}

/**
 * Select, prepare and claim one candidate in one transaction.
 * No provider access or content processing. The guarded scheduler
 * binds its committed discovery page before any queue mutation.
 * Uncertain commits must not be retried automatically.
 */
export async function claimSkipperCampaignReply(
  runId: string,
  parentSignal?: AbortSignal,
  expectedPage?: CandidatePage
) {
  parentSignal?.throwIfAborted();
  if (!isSkipperAuthorityGeneration(runId)) return reject();
  if (!enabled()) return null;
  const admin = (process.env.ADMIN_USERNAME ?? "").trim();
  const databaseBinding = captureCampaignDatabaseBinding();
  if (!admin) return reject();
  const deadline = AbortSignal.timeout(10000);
  const signal = parentSignal
    ? AbortSignal.any([parentSignal, deadline]) : deadline;
  const guard = createSkipperCampaignReplyMailboxGuard(signal);
  if (!guard) return reject();
  let expiresAt: number | undefined;
  function assertCurrent() {
    signal.throwIfAborted();
    if (!enabled() || !campaignDatabaseBindingIsCurrent(databaseBinding) ||
        (expectedPage && process.env.SKIPPER_CAMPAIGN_REPLY_STAGE_ENABLED !== "true") ||
        (process.env.ADMIN_USERNAME ?? "").trim() !== admin ||
        (expiresAt !== undefined && expiresAt <= Math.floor(Date.now() / 1000))) reject();
    guard!.assertCurrent();
  }
  type Claim = NonNullable<Awaited<ReturnType<typeof claimLockedSkipperCampaignReply>>>;
  const observed: { result?: Claim | null } = {};
  assertCurrent();
  const committed = await withSkipperCommercialDb(
    db => db.transaction(async transaction => {
      assertCurrent();
      const page = await inspectLockedSkipperCampaignReplyCandidates(transaction, runId, signal);
      assertCurrent();
      if (!page) {
        if (expectedPage) return reject();
        observed.result = null;
        return null;
      }
      if (!Object.isFrozen(page) || !Object.isFrozen(page.candidates) ||
          page.campaignRunId !== runId || page.commitConfirmed !== false ||
          page.candidateSelectionVerified !== true ||
          page.mailboxConfigurationBound !== true ||
          page.transmissionAuthorized !== false) return reject();
      if (expectedPage && !samePage(expectedPage,page)) return reject();
      guard.assertIdentity(page.mailboxKey, page.agentId);
      for (const candidate of page.candidates) {
        assertCurrent();
        guard.assertIdentity(candidate.mailboxKey, candidate.agentId);
        const recipient = await inspectLockedSkipperCampaignReplyRecipient(
          transaction, runId, candidate.incomingId, signal);
        assertCurrent();
        if (!recipient) continue;
        const scope = recipient.replyScope.scope;
        const owner = recipient.ownership.ownership;
        if (scope.campaignRequestId !== page.campaignRequestId ||
            scope.authorityGeneration !== page.authorityGeneration ||
            scope.authorizedBy !== page.authorizedBy ||
            recipient.incomingId !== candidate.incomingId ||
            recipient.memberId !== candidate.memberId ||
            owner.providerMessageId !== candidate.providerMessageId ||
            owner.providerThreadId !== candidate.providerThreadId) return reject();
        guard.assertIdentity(owner.mailboxKey, owner.agentId);
        expiresAt = scope.expiresAt;
        assertCurrent();
        const prepared = await prepareLockedSkipperCampaignReplyQueueEntry(
          transaction, runId, candidate.incomingId, signal);
        assertCurrent();
        if (!prepared || prepared.status !== "queued" ||
            prepared.incomingId !== candidate.incomingId ||
            prepared.campaignRunId !== runId ||
            prepared.campaignRequestId !== page.campaignRequestId ||
            prepared.authorityGeneration !== page.authorityGeneration ||
            prepared.memberId !== candidate.memberId ||
            prepared.authorizedBy !== page.authorizedBy ||
            prepared.commitConfirmed !== false ||
            prepared.queueEntryVerified !== true) return reject();
        const claim = await claimLockedSkipperCampaignReply(
          transaction, runId, candidate.incomingId, signal);
        assertCurrent();
        if (!claim) continue;
        if (!Object.isFrozen(claim) || claim.incomingId !== candidate.incomingId ||
            claim.executionRunId !== runId ||
            claim.campaignRequestId !== page.campaignRequestId ||
            claim.authorityGeneration !== page.authorityGeneration ||
            claim.authorizedBy !== page.authorizedBy ||
            claim.memberId !== candidate.memberId ||
            claim.providerMessageId !== candidate.providerMessageId ||
            claim.providerThreadId !== candidate.providerThreadId ||
            claim.claimWrittenInTransaction !== true || claim.commitConfirmed !== false ||
            claim.transmissionAuthorized !== false) return reject();
        guard.assertIdentity(claim.mailboxKey, claim.agentId);
        const [rows] = await transaction.execute(sql`
          SELECT incomingId FROM skipper_campaign_reply_queue
          WHERE BINARY incomingId = BINARY ${claim.incomingId}
            AND BINARY claimId = BINARY ${claim.claimId}
            AND BINARY executionRunId = BINARY ${runId}
            AND BINARY campaignRequestId = BINARY ${claim.campaignRequestId}
            AND BINARY authorityGeneration = BINARY ${claim.authorityGeneration}
            AND BINARY mailboxKey = BINARY ${claim.mailboxKey}
            AND BINARY agentId = BINARY ${claim.agentId}
            AND BINARY providerMessageId = BINARY ${claim.providerMessageId}
            AND BINARY providerThreadId = BINARY ${claim.providerThreadId}
            AND memberId = ${claim.memberId}
            AND authorizedBy = ${claim.authorizedBy}
            AND status = 'processing' AND claimedAt IS NOT NULL
            AND completedAt IS NULL
          LIMIT 2 FOR UPDATE
        `);
        assertCurrent();
        if (!Array.isArray(rows) || rows.length !== 1 ||
            Object.getOwnPropertyDescriptor(rows[0], "incomingId")?.value !== claim.incomingId)
          return reject();
        observed.result = claim;
        return claim;
      }
      observed.result = null;
      return null;
    }), signal);
  assertCurrent();
  if (observed.result === undefined || committed !== observed.result) return reject();
  if (!committed) return null;
  return Object.freeze({ ...committed, commitConfirmed: true as const });
}
