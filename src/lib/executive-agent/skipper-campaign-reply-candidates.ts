import "server-only";

import { sql } from "drizzle-orm";

import {
  createSkipperCampaignReplyMailboxGuard,
} from "./skipper-campaign-reply-mailbox";

import {
  isSkipperAuthorityGeneration,
} from "./skipper-authority-generation";

import {
  inspectLockedSkipperCampaignReplyScope,
} from "./skipper-campaign-reply-scope";

import {
  inspectLockedSkipperCampaignAttemptReconciliation,
} from "./skipper-campaign-attempt-reconciliation";

import {
  parseSkipperDatabaseInteger,
} from "./skipper-database-integer";

import {
  deriveSkipperCampaignIncomingId,
} from "./skipper-incoming-message-ownership";

type ReplyTransaction = Parameters<
  typeof inspectLockedSkipperCampaignReplyScope
>[0];

const PAGE_SIZE = 10;

function enabled(): boolean {
  return [
    "SKIPPER_CAMPAIGN_REPLY_CANDIDATES_ENABLED",
    "SKIPPER_CAMPAIGN_REPLY_MAILBOX_ENABLED",
    "SKIPPER_CAMPAIGN_REPLY_SCOPE_ENABLED",
    "SKIPPER_CAMPAIGN_REPLY_RECIPIENT_ENABLED",
    "SKIPPER_CAMPAIGN_REPLY_OWNERSHIP_ENABLED",
  ].every(
    flag => process.env[flag] === "true"
  );
}

/**
 * Select a bounded page of potential campaign replies.
 *
 * Requires a caller-owned transaction.
 *
 * Candidate selection does not establish recipient
 * eligibility, claim ownership or permission to decrypt,
 * draft, notify or transmit correspondence.
 *
 * Every candidate requires independent verification
 * before queue preparation or claim processing.
 */
export async function
inspectLockedSkipperCampaignReplyCandidates(
  transaction: ReplyTransaction,
  runId: string,
  signal: AbortSignal
) {
  signal.throwIfAborted();

  if (
    !enabled() ||
    !isSkipperAuthorityGeneration(runId)
  ) return null;

  const adminUsername =
    (process.env.ADMIN_USERNAME ?? "").trim();

  if (!adminUsername) return null;

  const capturedMailboxGuard =
    createSkipperCampaignReplyMailboxGuard(signal);

  if (!capturedMailboxGuard) return null;

  const mailboxGuard = capturedMailboxGuard;

  const mailboxIdentity = mailboxGuard.identity;

  mailboxGuard.assertCurrent();

  const replyScope =
    await inspectLockedSkipperCampaignReplyScope(
      transaction,
      runId,
      signal
    );

  signal.throwIfAborted();

  mailboxGuard.assertCurrent();

  if (!replyScope) return null;

  const scope = replyScope.scope;

  function assertCurrent(): void {
    signal.throwIfAborted();

    mailboxGuard.assertCurrent();

    if (
      !enabled() ||
      (process.env.ADMIN_USERNAME ?? "").trim()
        !== adminUsername ||
      scope.expiresAt <= Math.floor(Date.now() / 1000)
    ) {
      throw new Error(
        "CAMPAIGN_REPLY_CANDIDATES_AUTHORITY_LOST"
      );
    }
  }

  assertCurrent();

  if (
    !Object.isFrozen(replyScope) ||
    !Object.isFrozen(scope) ||
    replyScope.campaignRunId !== runId ||
    replyScope.replyPermissionVerified !== true ||
    replyScope.schedulerLockedInTransaction !== true ||
    scope.campaignRunId !== runId ||
    scope.stage !== "incoming_replies" ||
    scope.repliesEnabled !== true ||
    scope.scopeVerified !== true ||
    scope.schedulerLockedInTransaction !== true ||
    replyScope.campaignRequestId !==
      scope.campaignRequestId ||
    replyScope.authorityGeneration !==
      scope.authorityGeneration ||
    replyScope.authorizedBy !== scope.authorizedBy ||
    replyScope.recipientVerified !== false ||
    replyScope.messageOwnershipVerified !== false ||
    replyScope.queueClaimAuthorized !== false ||
    replyScope.decryptionAuthorized !== false ||
    replyScope.draftAuthorized !== false ||
    replyScope.replyAuthorized !== false ||
    replyScope.notificationAuthorized !== false ||
    replyScope.transmissionAuthorized !== false ||
    replyScope.ownershipReleaseAllowed !== false ||
    replyScope.automaticRetryAllowed !== false ||
    replyScope.commitConfirmed !== false
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_CANDIDATES_SCOPE_INVALID"
    );
  }

  const reconciliation =
    await inspectLockedSkipperCampaignAttemptReconciliation(
      transaction,
      runId,
      signal
    );

  assertCurrent();

  if (
    !Object.isFrozen(reconciliation) ||
    reconciliation.runId !== runId ||
    reconciliation.ownershipVerified !== true ||
    reconciliation.schedulerLockedInTransaction !== true ||
    reconciliation.ownershipReleaseAllowed !== false ||
    reconciliation.automaticRetryAllowed !== false ||
    reconciliation.transmissionAuthorized !== false ||
    typeof reconciliation.unresolvedAttemptsPresent
      !== "boolean"
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_CANDIDATES_RECONCILIATION_INVALID"
    );
  }

  if (reconciliation.unresolvedAttemptsPresent) {
    return null;
  }

  const [rows] = await transaction.execute(sql`
    SELECT
      i.id AS incomingId,
      i.campaignRequestId,
      i.authorityGeneration,
      i.authorizedBy,
      i.memberId,
      i.mailboxKey,
      i.agentId,
      i.providerMessageId,
      i.providerThreadId,
      i.receivedAtMs,
      i.providerAcceptedAtMs

    FROM skipper_campaign_incoming_correspondence i

    WHERE BINARY i.campaignRequestId =
          BINARY ${scope.campaignRequestId}

      AND BINARY i.authorityGeneration =
          BINARY ${scope.authorityGeneration}

      AND i.authorizedBy = ${scope.authorizedBy}

      AND BINARY i.mailboxKey =
          BINARY ${mailboxIdentity.mailboxKey}

      AND BINARY i.agentId =
          BINARY ${mailboxIdentity.agentId}

      AND i.memberId > 0
      AND i.encryptionBindingVersion = 1
      AND i.contentVersion = 1
      AND i.senderAddressMatched = 1
      AND i.cryptographicAuthenticationVerified = 0
      AND i.untrustedContent = 1

      AND i.providerMessageId <>
          i.originalProviderMessageId

      AND i.providerAcceptedAtMs >=
          ${scope.authorizedAfter * 1000}

      AND i.receivedAtMs > i.providerAcceptedAtMs

      AND i.receivedAtMs <
          ${scope.expiresAt * 1000}

      AND i.receivedAtMs <=
          FLOOR(
            UNIX_TIMESTAMP(UTC_TIMESTAMP(6)) * 1000
          )

      AND UTC_TIMESTAMP(6) <
          FROM_UNIXTIME(${scope.expiresAt})

      -- Exclude suppressed or missing contact preferences before the
      -- bounded page. Recipient/consent verification still occurs under
      -- the claim transaction; this is only a discovery prefilter.
      AND EXISTS (
        SELECT 1
        FROM skipper_campaign_recipients r
        INNER JOIN skipper_correspondence_preferences p
          ON p.memberId = r.memberId
          AND BINARY p.recipientEmail = BINARY r.recipientEmail
        WHERE BINARY r.requestId = BINARY i.campaignRequestId
          AND r.memberId = i.memberId
          AND p.suppressedAt IS NULL
          AND p.consentRecordedAt IS NOT NULL
          AND p.consentRecordedAt <= UTC_TIMESTAMP()
      )

      -- A verified later SENT reply retires only this exact incoming
      -- message without manufacturing a provider attempt or an opt-out.
      AND NOT EXISTS (
        SELECT 1 FROM executive_agent_audit_logs a
        WHERE a.adminUserId=i.authorizedBy AND BINARY a.targetId=BINARY i.id
          AND a.toolName='skipper_campaign_external_answer' AND a.actionType='reply_already_answered'
          AND a.targetType='campaign_incoming_message' AND a.prompt IS NULL AND a.approvalStatus='not_required'
          AND a.createdAt<=UTC_TIMESTAMP()
          AND BINARY a.id=BINARY CONCAT(
            SUBSTRING(SHA2(CONCAT('skipper-campaign-external-answer-v1:',i.id),256),1,8),'-',
            SUBSTRING(SHA2(CONCAT('skipper-campaign-external-answer-v1:',i.id),256),9,4),'-8',
            SUBSTRING(SHA2(CONCAT('skipper-campaign-external-answer-v1:',i.id),256),14,3),'-8',
            SUBSTRING(SHA2(CONCAT('skipper-campaign-external-answer-v1:',i.id),256),18,3),'-',
            SUBSTRING(SHA2(CONCAT('skipper-campaign-external-answer-v1:',i.id),256),21,12))
          AND BINARY a.inputJson=BINARY CONCAT('{"version":1,"incomingId":"',i.id,
            '","campaignRequestId":"',i.campaignRequestId,'","authorityGeneration":"',i.authorityGeneration,
            '","memberId":',i.memberId,',"mailboxKey":"',i.mailboxKey,'","agentId":"',i.agentId,
            '","providerMessageId":"',i.providerMessageId,'","providerThreadId":"',i.providerThreadId,
            '","receivedAtMs":',i.receivedAtMs,'}')
          AND BINARY a.outputJson=BINARY '{"version":1,"result":"later_sent_message_verified","transmissionAuthorized":false}'
      )

      AND NOT EXISTS (
        SELECT 1
        FROM skipper_campaign_reply_queue q
        WHERE BINARY q.incomingId = BINARY i.id
          AND (
            q.status <> 'queued'
            OR q.claimId IS NOT NULL
            OR q.executionRunId IS NOT NULL
            OR q.claimedAt IS NOT NULL
            OR q.completedAt IS NOT NULL
          )
      )

      AND NOT EXISTS (
        SELECT 1
        FROM skipper_campaign_reply_queue active
        WHERE active.memberId = i.memberId
          AND active.status IN (
            'processing', 'review'
          )
      )

    ORDER BY i.receivedAtMs ASC, i.id ASC

    LIMIT 11
    FOR UPDATE
  `);

  assertCurrent();

  if (
    !Array.isArray(rows) ||
    rows.length > PAGE_SIZE + 1
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_CANDIDATES_RESULT_INVALID"
    );
  }

  const candidates: Readonly<{
    incomingId: string;
    memberId: number;
    mailboxKey: string;
    agentId: string;
    providerMessageId: string;
    providerThreadId: string;
    receivedAtMs: number;
    providerAcceptedAtMs: number;
  }>[] = [];

  const incomingIds = new Set<string>();
  const mailboxMessages = new Set<string>();
  const agentMessages = new Set<string>();

  let previousTime = -1;
  let previousId = "";

  for (const raw of rows) {
    if (
      !raw ||
      typeof raw !== "object" ||
      Array.isArray(raw)
    ) {
      throw new Error(
        "CAMPAIGN_REPLY_CANDIDATE_INVALID"
      );
    }

    const row: Record<string, unknown> =
      Object.create(null);

    for (const field of [
      "incomingId",
      "campaignRequestId",
      "authorityGeneration",
      "authorizedBy",
      "memberId",
      "mailboxKey",
      "agentId",
      "providerMessageId",
      "providerThreadId",
      "receivedAtMs",
      "providerAcceptedAtMs",
    ]) {
      const descriptor =
        Object.getOwnPropertyDescriptor(raw, field);

      if (
        !descriptor ||
        !Object.prototype.hasOwnProperty.call(
          descriptor, "value"
        )
      ) {
        throw new Error(
          "CAMPAIGN_REPLY_CANDIDATE_INVALID"
        );
      }

      row[field] = descriptor.value;
    }

    const memberId =
      parseSkipperDatabaseInteger(row.memberId);

    const authorizedBy =
      parseSkipperDatabaseInteger(row.authorizedBy);

    const receivedAtMs =
      parseSkipperDatabaseInteger(row.receivedAtMs);

    const providerAcceptedAtMs =
      parseSkipperDatabaseInteger(
        row.providerAcceptedAtMs
      );

    if (
      typeof row.incomingId !== "string" ||
      !/^[a-f0-9]{64}$/.test(row.incomingId) ||
      row.campaignRequestId !==
        scope.campaignRequestId ||
      row.authorityGeneration !==
        scope.authorityGeneration ||
      authorizedBy !== scope.authorizedBy ||
      !Number.isSafeInteger(memberId) ||
      memberId <= 0 ||
      typeof row.mailboxKey !== "string" ||
      !/^[a-f0-9]{64}$/.test(row.mailboxKey) ||
      typeof row.agentId !== "string" ||
      !/^[A-Za-z0-9_.:-]{1,191}$/.test(row.agentId) ||
      typeof row.providerMessageId !== "string" ||
      !/^[A-Za-z0-9_-]{1,191}$/
        .test(row.providerMessageId) ||
      typeof row.providerThreadId !== "string" ||
      !/^[A-Za-z0-9_-]{1,191}$/
        .test(row.providerThreadId) ||
      !Number.isSafeInteger(receivedAtMs) ||
      !Number.isSafeInteger(providerAcceptedAtMs) ||
      providerAcceptedAtMs <
        scope.authorizedAfter * 1000 ||
      receivedAtMs <= providerAcceptedAtMs ||
      receivedAtMs >= scope.expiresAt * 1000 ||
      receivedAtMs > Date.now()
    ) {
      throw new Error(
        "CAMPAIGN_REPLY_CANDIDATE_INVALID"
      );
    }

    if (
      deriveSkipperCampaignIncomingId(
        row.mailboxKey,
        row.providerMessageId
      ) !== row.incomingId
    ) {
      throw new Error(
        "CAMPAIGN_REPLY_CANDIDATE_IDENTITY_MISMATCH"
      );
    }

    if (
      receivedAtMs < previousTime ||
      (
        receivedAtMs === previousTime &&
        row.incomingId <= previousId
      )
    ) {
      throw new Error(
        "CAMPAIGN_REPLY_CANDIDATE_ORDER_INVALID"
      );
    }

    mailboxGuard.assertIdentity(
      row.mailboxKey,
      row.agentId
    );

    const mailboxMessage = JSON.stringify([
      row.mailboxKey,
      row.providerMessageId,
    ]);

    const agentMessage = JSON.stringify([
      row.agentId,
      row.providerMessageId,
    ]);

    if (
      incomingIds.has(row.incomingId) ||
      mailboxMessages.has(mailboxMessage) ||
      agentMessages.has(agentMessage)
    ) {
      throw new Error(
        "CAMPAIGN_REPLY_CANDIDATE_DUPLICATE"
      );
    }

    incomingIds.add(row.incomingId);
    mailboxMessages.add(mailboxMessage);
    agentMessages.add(agentMessage);

    previousTime = receivedAtMs;
    previousId = row.incomingId;

    candidates.push(Object.freeze({
      incomingId: row.incomingId,
      memberId,
      mailboxKey: row.mailboxKey,
      agentId: row.agentId,
      providerMessageId: row.providerMessageId,
      providerThreadId: row.providerThreadId,
      receivedAtMs,
      providerAcceptedAtMs,
    }));
  }

  assertCurrent();

  return Object.freeze({
    campaignRunId: runId,
    campaignRequestId: scope.campaignRequestId,
    authorityGeneration: scope.authorityGeneration,
    authorizedBy: scope.authorizedBy,

    mailboxKey: mailboxIdentity.mailboxKey,
    agentId: mailboxIdentity.agentId,
    mailboxConfigurationBound: true as const,
    providerIdentityVerified: false as const,

    candidates: Object.freeze(
      candidates.slice(0, PAGE_SIZE)
    ),

    hasMore: candidates.length > PAGE_SIZE,

    candidateSelectionVerified: true as const,
    schedulerLockedInTransaction: true as const,
    recipientVerified: false as const,
    messageOwnershipVerified: false as const,
    queuePreparationAuthorized: false as const,
    queueClaimAuthorized: false as const,
    decryptionAuthorized: false as const,
    draftAuthorized: false as const,
    replyAuthorized: false as const,
    notificationAuthorized: false as const,
    transmissionAuthorized: false as const,
    ownershipReleaseAllowed: false as const,
    automaticRetryAllowed: false as const,
    commitConfirmed: false as const,
  });
}
