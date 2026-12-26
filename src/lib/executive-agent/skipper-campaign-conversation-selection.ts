import "server-only";

import {
  isSkipperAuthorityGeneration,
} from "./skipper-authority-generation";

import {
  campaignRegistrationEnabled,
} from "./skipper-campaign-registration-claim";

import {
  withSkipperCommercialDb,
} from "./skipper-commercial-db";

import {
  inspectLockedSkipperCampaignConversationThreads,
  type CampaignConversationCursor,
  type CampaignConversationPage,
} from "./skipper-campaign-conversation-threads";

const MAX_PAGE_SIZE = 10;
const SELECTION_DEADLINE_MS = 10000;

export type CommittedCampaignConversationSelection =
  Readonly<{
    campaignRunId: string;
    page: CampaignConversationPage;
    commitConfirmed: boolean;
    selectionOnly: true;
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
      === "true"
  );
}

function snapshotCursor(
  input: unknown
): CampaignConversationCursor | null {
  if (input === null) return null;

  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Reflect.ownKeys(input).length !== 3
  ) {
    throw new Error(
      "CAMPAIGN_SELECTION_CURSOR_INVALID"
    );
  }

  const fields: Record<string, unknown> =
    Object.create(null);

  for (const field of [
    "campaignRequestId",
    "authorityGeneration",
    "afterReservationId",
  ]) {
    const descriptor =
      Object.getOwnPropertyDescriptor(
        input,
        field
      );

    if (
      !descriptor ||
      !descriptor.enumerable ||
      !Object.prototype.hasOwnProperty.call(
        descriptor,
        "value"
      )
    ) {
      throw new Error(
        "CAMPAIGN_SELECTION_CURSOR_INVALID"
      );
    }

    fields[field] = descriptor.value;
  }

  const {
    campaignRequestId,
    authorityGeneration,
    afterReservationId,
  } = fields;

  if (
    !isSkipperAuthorityGeneration(
      campaignRequestId
    ) ||

    !isSkipperAuthorityGeneration(
      authorityGeneration
    ) ||

    campaignRequestId === authorityGeneration ||

    typeof afterReservationId !== "string" ||

    !/^skipper-[a-f0-9]{64}$/
      .test(afterReservationId)
  ) {
    throw new Error(
      "CAMPAIGN_SELECTION_CURSOR_INVALID"
    );
  }

  return Object.freeze({
    campaignRequestId,
    authorityGeneration,
    afterReservationId,
  });
}

function assertRestrictedPage(
  page: CampaignConversationPage,
  runId: string,
  cursor: CampaignConversationCursor | null
): void {
  if (
    !page ||
    typeof page !== "object" ||
    !Object.isFrozen(page) ||
    page.mailboxReadAuthorized !== false ||
    !Array.isArray(page.threads) ||
    !Object.isFrozen(page.threads) ||
    page.threads.length > MAX_PAGE_SIZE
  ) {
    throw new Error(
      "CAMPAIGN_SELECTION_PAGE_INVALID"
    );
  }

  if (
    page.status === "disabled" ||
    page.status === "none"
  ) {
    if (
      page.threads.length !== 0 ||
      page.nextCursor !== null
    ) {
      throw new Error(
        "CAMPAIGN_SELECTION_PAGE_INVALID"
      );
    }

    if (cursor !== null) {
      throw new Error(
        "CAMPAIGN_SELECTION_CURSOR_STALE"
      );
    }

    return;
  }

  if (
    page.status !== "selected" ||
    !page.scope ||
    !Object.isFrozen(page.scope) ||
    page.replyAuthorized !== false ||
    page.notificationAuthorized !== false ||
    page.transmissionAuthorized !== false
  ) {
    throw new Error(
      "CAMPAIGN_SELECTION_PAGE_INVALID"
    );
  }

  const scope = page.scope;

  if (
    scope.status !== "selected" ||
    scope.campaignRunId !== runId ||
    scope.stage !== "incoming_sync" ||
    scope.scopeVerified !== true ||
    scope.schedulerLockedInTransaction !== true ||
    scope.incomingReadAuthorized !== false ||
    scope.replyAuthorized !== false ||
    scope.notificationAuthorized !== false ||
    scope.transmissionAuthorized !== false ||
    scope.ownershipReleaseAllowed !== false ||

    !isSkipperAuthorityGeneration(
      scope.campaignRequestId
    ) ||

    !isSkipperAuthorityGeneration(
      scope.authorityGeneration
    ) ||

    new Set([
      runId,
      scope.campaignRequestId,
      scope.authorityGeneration,
    ]).size !== 3 ||

    !Number.isSafeInteger(scope.authorizedBy) ||
    scope.authorizedBy <= 0 ||
    scope.authorizedBy > 2147483647 ||

    typeof scope.repliesEnabled !== "boolean" ||
    typeof scope.notificationsEnabled !== "boolean" ||

    !Number.isSafeInteger(scope.authorizedAfter) ||
    scope.authorizedAfter <= 0 ||

    !Number.isSafeInteger(scope.expiresAt) ||
    scope.expiresAt <= scope.authorizedAfter
  ) {
    throw new Error(
      "CAMPAIGN_SELECTION_SCOPE_INVALID"
    );
  }

  const now = Math.floor(Date.now() / 1000);

  if (
    now < scope.authorizedAfter ||
    now >= scope.expiresAt
  ) {
    throw new Error(
      "CAMPAIGN_SELECTION_SCOPE_EXPIRED"
    );
  }

  if (
    cursor !== null &&
    (
      cursor.campaignRequestId !==
        scope.campaignRequestId ||

      cursor.authorityGeneration !==
        scope.authorityGeneration
    )
  ) {
    throw new Error(
      "CAMPAIGN_SELECTION_CURSOR_STALE"
    );
  }

  let previous =
    cursor?.afterReservationId ?? "";

  const members = new Set<number>();
  const providerThreads = new Set<string>();

  for (const thread of page.threads) {
    if (
      !thread ||
      !Object.isFrozen(thread) ||

      thread.campaignRequestId !==
        scope.campaignRequestId ||

      thread.authorityGeneration !==
        scope.authorityGeneration ||

      thread.authorizedBy !== scope.authorizedBy ||

      typeof thread.reservationId !== "string" ||

      !/^skipper-[a-f0-9]{64}$/
        .test(thread.reservationId) ||

      thread.reservationId <= previous ||

      !Number.isSafeInteger(thread.memberId) ||
      thread.memberId <= 0 ||

      typeof thread.providerThreadId !== "string" ||

      !/^[A-Za-z0-9_-]{1,191}$/
        .test(thread.providerThreadId) ||

      members.has(thread.memberId) ||

      providerThreads.has(
        thread.providerThreadId
      )
    ) {
      throw new Error(
        "CAMPAIGN_SELECTION_THREAD_INVALID"
      );
    }

    members.add(thread.memberId);

    providerThreads.add(
      thread.providerThreadId
    );

    previous = thread.reservationId;
  }

  if (page.nextCursor !== null) {
    if (
      !Object.isFrozen(page.nextCursor) ||
      page.threads.length !== MAX_PAGE_SIZE ||

      page.nextCursor.campaignRequestId !==
        scope.campaignRequestId ||

      page.nextCursor.authorityGeneration !==
        scope.authorityGeneration ||

      page.nextCursor.afterReservationId !==
        previous
    ) {
      throw new Error(
        "CAMPAIGN_SELECTION_CONTINUATION_INVALID"
      );
    }
  }
}

function receipt(
  runId: string,
  page: CampaignConversationPage,
  commitConfirmed: boolean
): CommittedCampaignConversationSelection {
  return Object.freeze({
    campaignRunId: runId,
    page,
    commitConfirmed,
    selectionOnly: true as const,
    mailboxReadAuthorized: false as const,
    replyAuthorized: false as const,
    notificationAuthorized: false as const,
    transmissionAuthorized: false as const,
    ownershipReleaseAllowed: false as const,
  });
}

/**
 * Complete a read-only campaign conversation selection
 * under the current scheduler's transaction ownership.
 *
 * A successful receipt confirms that the read transaction
 * returned normally. It does not prove that ownership or
 * campaign authorization persists after the transaction.
 *
 * No provider access, decryption, mutation, transmission,
 * automatic retry or ownership release is authorized.
 */
export async function
selectSkipperCampaignConversationPage(
  runId: string,
  cursor: CampaignConversationCursor | null = null,
  parentSignal?: AbortSignal
): Promise<CommittedCampaignConversationSelection> {
  parentSignal?.throwIfAborted();

  if (!isSkipperAuthorityGeneration(runId)) {
    throw new Error(
      "CAMPAIGN_SELECTION_RUN_INVALID"
    );
  }

  const reviewedCursor =
    snapshotCursor(cursor);

  if (!enabled()) {
    if (reviewedCursor !== null) {
      throw new Error(
        "CAMPAIGN_SELECTION_CURSOR_STALE"
      );
    }

    return receipt(
      runId,
      Object.freeze({
        status: "disabled" as const,
        threads: Object.freeze([] as const),
        nextCursor: null,
        mailboxReadAuthorized: false as const,
      }),
      false
    );
  }

  const adminUsername =
    (process.env.ADMIN_USERNAME ?? "").trim();

  if (!adminUsername) {
    throw new Error(
      "CAMPAIGN_SELECTION_EXECUTIVE_UNAVAILABLE"
    );
  }

  const deadline = AbortSignal.timeout(
    SELECTION_DEADLINE_MS
  );

  const signal = parentSignal
    ? AbortSignal.any([
        parentSignal,
        deadline,
      ])
    : deadline;

  const assertCurrent = (): void => {
    signal.throwIfAborted();

    if (
      !enabled() ||

      (process.env.ADMIN_USERNAME ?? "").trim()
        !== adminUsername
    ) {
      throw new Error(
        "CAMPAIGN_SELECTION_AUTHORIZATION_CHANGED"
      );
    }
  };

  const observed: {
    page?: CampaignConversationPage;
  } = {};

  assertCurrent();

  const committed = await withSkipperCommercialDb(
    db => db.transaction(async transaction => {
      assertCurrent();

      const page =
        await inspectLockedSkipperCampaignConversationThreads(
          transaction,
          runId,
          reviewedCursor,
          signal
        );

      assertCurrent();

      assertRestrictedPage(
        page,
        runId,
        reviewedCursor
      );

      observed.page = page;

      return page;
    }),
    signal
  );

  assertCurrent();

  if (
    !observed.page ||
    committed !== observed.page
  ) {
    throw new Error(
      "CAMPAIGN_SELECTION_COMMIT_UNCONFIRMED"
    );
  }

  assertRestrictedPage(
    committed,
    runId,
    reviewedCursor
  );

  assertCurrent();

  return receipt(
    runId,
    committed,
    true
  );
}
