import "server-only";

import {
  selectSkipperCampaignConversationPage,
  type CommittedCampaignConversationSelection,
} from "./skipper-campaign-conversation-selection";

import type {
  CampaignConversationCursor,
  CampaignConversationThread,
} from "./skipper-campaign-conversation-threads";

import {
  campaignRegistrationEnabled,
} from "./skipper-campaign-registration-claim";

type SelectedPage = Extract<
  CommittedCampaignConversationSelection["page"],
  { status: "selected" }
>;

export type CampaignIncomingRevalidation =
  Readonly<{
    campaignRunId: string;
    scope: SelectedPage["scope"];
    thread: CampaignConversationThread;
    persistedRevalidationConfirmed: true;
    mailboxReadAuthorized: false;
    replyAuthorized: false;
    notificationAuthorized: false;
    transmissionAuthorized: false;
    ownershipReleaseAllowed: false;
  }>;

const DEADLINE_MS = 15000;

function enabled(): boolean {
  return (
    campaignRegistrationEnabled() &&
    process.env.SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED
      === "true" &&
    process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED
      === "true"
  );
}

function sameRecord(
  left: object,
  right: object
): boolean {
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

/**
 * Revalidate one previously selected conversation
 * against a fresh committed persisted selection.
 *
 * Evidence only: no provider access, transmission,
 * notification, mutation or ownership release.
 *
 * This receipt does not guarantee continuing authority
 * after the revalidation transaction has completed.
 */
export async function
revalidateSkipperCampaignIncomingConversation(
  selection: CommittedCampaignConversationSelection,
  reservationId: string,
  cursor: CampaignConversationCursor | null = null,
  parentSignal?: AbortSignal
): Promise<CampaignIncomingRevalidation | null> {
  parentSignal?.throwIfAborted();

  if (!enabled()) return null;

  if (
    !selection ||
    !Object.isFrozen(selection) ||
    selection.commitConfirmed !== true ||
    selection.selectionOnly !== true ||
    selection.mailboxReadAuthorized !== false ||
    selection.replyAuthorized !== false ||
    selection.notificationAuthorized !== false ||
    selection.transmissionAuthorized !== false ||
    selection.ownershipReleaseAllowed !== false ||
    typeof reservationId !== "string" ||
    !/^skipper-[a-f0-9]{64}$/.test(reservationId)
  ) return null;

  const previous = selection.page;

  if (
    !previous ||
    previous.status !== "selected" ||
    !Object.isFrozen(previous) ||
    !Object.isFrozen(previous.scope) ||
    !Object.isFrozen(previous.threads) ||
    previous.mailboxReadAuthorized !== false ||
    previous.replyAuthorized !== false ||
    previous.notificationAuthorized !== false ||
    previous.transmissionAuthorized !== false
  ) return null;

  const matches = previous.threads.filter(
    thread => thread.reservationId === reservationId
  );

  if (
    matches.length !== 1 ||
    !Object.isFrozen(matches[0])
  ) return null;

  const expected = matches[0];

  const adminUsername =
    (process.env.ADMIN_USERNAME ?? "").trim();

  if (!adminUsername) return null;

  const deadline = AbortSignal.timeout(DEADLINE_MS);

  const signal = parentSignal
    ? AbortSignal.any([parentSignal, deadline])
    : deadline;

  function assertCurrent(): void {
    signal.throwIfAborted();

    if (
      !enabled() ||
      (process.env.ADMIN_USERNAME ?? "").trim()
        !== adminUsername
    ) {
      throw new Error(
        "CAMPAIGN_INCOMING_REVALIDATION_DISABLED"
      );
    }
  }

  assertCurrent();

  const fresh =
    await selectSkipperCampaignConversationPage(
      selection.campaignRunId,
      cursor,
      signal
    );

  assertCurrent();

  if (
    fresh.commitConfirmed !== true ||
    fresh.selectionOnly !== true ||
    fresh.campaignRunId !== selection.campaignRunId ||
    fresh.mailboxReadAuthorized !== false ||
    fresh.replyAuthorized !== false ||
    fresh.notificationAuthorized !== false ||
    fresh.transmissionAuthorized !== false ||
    fresh.ownershipReleaseAllowed !== false ||
    fresh.page.status !== "selected"
  ) return null;

  const current = fresh.page;

  if (
    current.mailboxReadAuthorized !== false ||
    current.replyAuthorized !== false ||
    current.notificationAuthorized !== false ||
    current.transmissionAuthorized !== false ||
    !sameRecord(previous.scope, current.scope)
  ) return null;

  const candidates = current.threads.filter(
    thread => thread.reservationId === reservationId
  );

  if (
    candidates.length !== 1 ||
    !sameRecord(expected, candidates[0])
  ) return null;

  const now = Math.floor(Date.now() / 1000);

  if (
    now < current.scope.authorizedAfter ||
    now >= current.scope.expiresAt
  ) return null;

  assertCurrent();

  return Object.freeze({
    campaignRunId: fresh.campaignRunId,
    scope: current.scope,
    thread: candidates[0],
    persistedRevalidationConfirmed: true as const,
    mailboxReadAuthorized: false as const,
    replyAuthorized: false as const,
    notificationAuthorized: false as const,
    transmissionAuthorized: false as const,
    ownershipReleaseAllowed: false as const,
  });
}
