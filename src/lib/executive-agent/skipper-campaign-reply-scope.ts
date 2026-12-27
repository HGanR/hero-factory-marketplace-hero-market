import "server-only";

import {
  inspectLockedSkipperCampaignIncomingScope,
  type SkipperCampaignIncomingScope,
} from "./skipper-campaign-incoming-scope";

import {
  isSkipperAuthorityGeneration,
} from "./skipper-authority-generation";

type ReplyTransaction = Parameters<
  typeof inspectLockedSkipperCampaignIncomingScope
>[0];

type SelectedScope = Extract<
  SkipperCampaignIncomingScope,
  { status: "selected" }
>;

export type CampaignReplyScope = Readonly<{
  scope: SelectedScope;
  campaignRunId: string;
  campaignRequestId: string;
  authorityGeneration: string;
  authorizedBy: number;
  expiresAt: number;
  replyPermissionVerified: true;
  notificationsEnabled: boolean;
  schedulerLockedInTransaction: true;
  recipientVerified: false;
  messageOwnershipVerified: false;
  queueClaimAuthorized: false;
  decryptionAuthorized: false;
  draftAuthorized: false;
  replyAuthorized: false;
  notificationAuthorized: false;
  transmissionAuthorized: false;
  ownershipReleaseAllowed: false;
  automaticRetryAllowed: false;
  commitConfirmed: false;
}>;

function enabled(): boolean {
  return (
    process.env.SKIPPER_CAMPAIGN_REPLY_SCOPE_ENABLED
      === "true"
  );
}

/**
 * Inspect persisted reply policy under the caller's
 * existing incoming_replies transaction.
 *
 * Policy evidence only. No recipient discovery,
 * queue mutation, decryption, AI invocation,
 * provider access, notification or transmission.
 */
export async function
inspectLockedSkipperCampaignReplyScope(
  transaction: ReplyTransaction,
  runId: string,
  signal?: AbortSignal
): Promise<CampaignReplyScope | null> {
  signal?.throwIfAborted();

  if (
    !enabled() ||
    !isSkipperAuthorityGeneration(runId)
  ) return null;

  const adminUsername =
    (process.env.ADMIN_USERNAME ?? "").trim();

  if (!adminUsername) return null;

  const scope =
    await inspectLockedSkipperCampaignIncomingScope(
      transaction,
      runId,
      "incoming_replies",
      signal
    );

  signal?.throwIfAborted();

  if (
    !enabled() ||
    (process.env.ADMIN_USERNAME ?? "").trim()
      !== adminUsername
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_SCOPE_DISABLED"
    );
  }

  if (
    scope.status === "disabled" ||
    scope.status === "none"
  ) return null;

  const now = Math.floor(Date.now() / 1000);

  if (
    !Object.isFrozen(scope) ||
    scope.campaignRunId !== runId ||
    scope.stage !== "incoming_replies" ||
    scope.scopeVerified !== true ||
    scope.schedulerLockedInTransaction !== true ||
    scope.incomingReadAuthorized !== false ||
    scope.replyAuthorized !== false ||
    scope.notificationAuthorized !== false ||
    scope.transmissionAuthorized !== false ||
    scope.ownershipReleaseAllowed !== false ||
    scope.commitConfirmed !== false ||
    !isSkipperAuthorityGeneration(
      scope.campaignRequestId
    ) ||
    !isSkipperAuthorityGeneration(
      scope.authorityGeneration
    ) ||
    scope.campaignRequestId ===
      scope.authorityGeneration ||
    scope.campaignRequestId === runId ||
    scope.authorityGeneration === runId ||
    !Number.isSafeInteger(scope.authorizedBy) ||
    scope.authorizedBy <= 0 ||
    scope.authorizedBy > 2147483647 ||
    !Number.isSafeInteger(scope.authorizedAfter) ||
    !Number.isSafeInteger(scope.expiresAt) ||
    scope.authorizedAfter <= 0 ||
    scope.authorizedAfter > now ||
    scope.expiresAt <= now ||
    typeof scope.repliesEnabled !== "boolean" ||
    typeof scope.notificationsEnabled !== "boolean"
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_SCOPE_UNVERIFIED"
    );
  }

  if (scope.repliesEnabled !== true) return null;

  signal?.throwIfAborted();

  return Object.freeze({
    scope,
    campaignRunId: runId,
    campaignRequestId: scope.campaignRequestId,
    authorityGeneration: scope.authorityGeneration,
    authorizedBy: scope.authorizedBy,
    expiresAt: scope.expiresAt,
    replyPermissionVerified: true as const,
    notificationsEnabled: scope.notificationsEnabled,
    schedulerLockedInTransaction: true as const,
    recipientVerified: false as const,
    messageOwnershipVerified: false as const,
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
