import "server-only";

import {
  campaignRegistrationEnabled,
} from "./skipper-campaign-registration-claim";

import {
  inspectLockedSkipperCampaignConversationThreads,
  type CampaignConversationCursor,
  type CampaignConversationThread,
} from "./skipper-campaign-conversation-threads";

import type {
  CommittedCampaignConversationSelection,
} from "./skipper-campaign-conversation-selection";

import type {
  SkipperCampaignIncomingScope,
} from "./skipper-campaign-incoming-scope";

type IncomingTransaction = Parameters<
  typeof inspectLockedSkipperCampaignConversationThreads
>[0];

type SelectedScope = Extract<
  SkipperCampaignIncomingScope,
  { status: "selected" }
>;

export type CampaignIncomingPersistenceAuthorization =
  Readonly<{
    campaignRunId: string;
    scope: SelectedScope;
    thread: CampaignConversationThread;
    persistedAuthorizationConfirmed: true;
    conversationLockedInTransaction: true;
    schedulerLockedInTransaction: true;
    persistenceAuthorized: false;
    commitConfirmed: false;
    mailboxReadAuthorized: false;
    replyAuthorized: false;
    notificationAuthorized: false;
    transmissionAuthorized: false;
    ownershipReleaseAllowed: false;
  }>;

function enabled(): boolean {
  return (
    campaignRegistrationEnabled() &&
    process.env.SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED
      === "true" &&
    process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED
      === "true" &&
    process.env.SKIPPER_CAMPAIGN_THREAD_GATEWAY_ENABLED
      === "true" &&
    process.env.SKIPPER_CAMPAIGN_MESSAGE_HEADER_GATEWAY_ENABLED
      === "true" &&
    process.env.SKIPPER_CAMPAIGN_MESSAGE_CONTENT_GATEWAY_ENABLED
      === "true" &&
    process.env.SKIPPER_INCOMING_MESSAGE_OWNERSHIP_ENABLED
      === "true" &&
    process.env.SKIPPER_CAMPAIGN_MESSAGE_PERSISTENCE_ENABLED
      === "true"
  );
}

function sameRecord(
  left: object,
  right: object
): boolean {
  if (
    !left ||
    !right ||
    !Object.isFrozen(left) ||
    !Object.isFrozen(right)
  ) return false;

  const keys = Reflect.ownKeys(left);

  if (
    keys.length !== Reflect.ownKeys(right).length
  ) return false;

  return keys.every(key => {
    const a = Object.getOwnPropertyDescriptor(
      left, key
    );

    const b = Object.getOwnPropertyDescriptor(
      right, key
    );

    return (
      !!a &&
      !!b &&
      a.enumerable === true &&
      b.enumerable === true &&
      Object.prototype.hasOwnProperty.call(
        a, "value"
      ) &&
      Object.prototype.hasOwnProperty.call(
        b, "value"
      ) &&
      Object.is(a.value, b.value)
    );
  });
}

function restricted(
  value: {
    replyAuthorized: boolean;
    notificationAuthorized: boolean;
    transmissionAuthorized: boolean;
  }
): boolean {
  return (
    value.replyAuthorized === false &&
    value.notificationAuthorized === false &&
    value.transmissionAuthorized === false
  );
}

function currentScope(
  scope: SelectedScope,
  runId: string
): boolean {
  const now = Math.floor(Date.now() / 1000);

  return (
    Object.isFrozen(scope) &&
    scope.status === "selected" &&
    scope.campaignRunId === runId &&
    scope.stage === "incoming_sync" &&
    scope.scopeVerified === true &&
    scope.schedulerLockedInTransaction === true &&
    scope.incomingReadAuthorized === false &&
    scope.commitConfirmed === false &&
    scope.ownershipReleaseAllowed === false &&
    restricted(scope) &&
    Number.isSafeInteger(scope.authorizedAfter) &&
    Number.isSafeInteger(scope.expiresAt) &&
    scope.authorizedAfter > 0 &&
    scope.authorizedAfter <= now &&
    scope.expiresAt > now
  );
}

/**
 * Revalidate a previously selected campaign conversation
 * inside the caller's eventual persistence transaction.
 *
 * Reuses existing scheduler, authority, consent,
 * suppression, recipient and transmission journal checks.
 *
 * This is locked authorization evidence only.
 * It does not independently authorize a database write,
 * mailbox read, reply, notification or transmission.
 *
 * The caller must subsequently verify mailbox identity,
 * content binding and exclusive message ownership.
 */
export async function
inspectLockedSkipperCampaignIncomingPersistenceAuthorization(
  transaction: IncomingTransaction,
  selection: CommittedCampaignConversationSelection,
  reservationId: string,
  cursor: CampaignConversationCursor | null,
  signal: AbortSignal
): Promise<CampaignIncomingPersistenceAuthorization> {
  signal.throwIfAborted();

  const reject = (): never => {
    throw new Error(
      "CAMPAIGN_INCOMING_PERSISTENCE_AUTHORIZATION_UNVERIFIED"
    );
  };

  const adminUsername =
    (process.env.ADMIN_USERNAME ?? "").trim();

  if (!enabled() || !adminUsername) {
    return reject();
  }

  function assertCurrent(): void {
    signal.throwIfAborted();

    if (
      !enabled() ||
      (process.env.ADMIN_USERNAME ?? "").trim()
        !== adminUsername
    ) {
      reject();
    }
  }

  if (
    !selection ||
    !Object.isFrozen(selection) ||
    selection.commitConfirmed !== true ||
    selection.selectionOnly !== true ||
    selection.mailboxReadAuthorized !== false ||
    selection.ownershipReleaseAllowed !== false ||
    !restricted(selection) ||
    typeof reservationId !== "string" ||
    !/^skipper-[a-f0-9]{64}$/.test(reservationId)
  ) return reject();

  const previous = selection.page;

  if (
    !previous ||
    previous.status !== "selected" ||
    !Object.isFrozen(previous) ||
    !Object.isFrozen(previous.threads) ||
    previous.mailboxReadAuthorized !== false ||
    !restricted(previous) ||
    !currentScope(
      previous.scope,
      selection.campaignRunId
    )
  ) return reject();

  const matches = previous.threads.filter(
    thread => thread.reservationId === reservationId
  );

  if (
    matches.length !== 1 ||
    !Object.isFrozen(matches[0])
  ) return reject();

  const expected = matches[0];

  assertCurrent();

  const fresh =
    await inspectLockedSkipperCampaignConversationThreads(
      transaction,
      selection.campaignRunId,
      cursor,
      signal
    );

  assertCurrent();

  if (
    !fresh ||
    fresh.status !== "selected" ||
    !Object.isFrozen(fresh) ||
    !Object.isFrozen(fresh.threads) ||
    fresh.mailboxReadAuthorized !== false ||
    !restricted(fresh) ||
    !currentScope(
      fresh.scope,
      selection.campaignRunId
    ) ||
    !sameRecord(previous.scope, fresh.scope)
  ) return reject();

  const candidates = fresh.threads.filter(
    thread => thread.reservationId === reservationId
  );

  if (
    candidates.length !== 1 ||
    !sameRecord(expected, candidates[0])
  ) return reject();

  const thread = candidates[0];

  if (
    thread.campaignRequestId !==
      fresh.scope.campaignRequestId ||
    thread.authorityGeneration !==
      fresh.scope.authorityGeneration ||
    thread.authorizedBy !== fresh.scope.authorizedBy ||
    !Number.isSafeInteger(thread.memberId) ||
    thread.memberId <= 0 ||
    !Number.isSafeInteger(thread.providerAcceptedAtMs) ||
    thread.providerAcceptedAtMs <
      fresh.scope.authorizedAfter * 1000 ||
    thread.providerAcceptedAtMs >=
      fresh.scope.expiresAt * 1000 ||
    thread.providerAcceptedAtMs > Date.now()
  ) return reject();

  assertCurrent();

  if (
    !currentScope(
      fresh.scope,
      selection.campaignRunId
    )
  ) return reject();

  return Object.freeze({
    campaignRunId: selection.campaignRunId,
    scope: fresh.scope,
    thread,
    persistedAuthorizationConfirmed: true as const,
    conversationLockedInTransaction: true as const,
    schedulerLockedInTransaction: true as const,
    persistenceAuthorized: false as const,
    commitConfirmed: false as const,
    mailboxReadAuthorized: false as const,
    replyAuthorized: false as const,
    notificationAuthorized: false as const,
    transmissionAuthorized: false as const,
    ownershipReleaseAllowed: false as const,
  });
}
