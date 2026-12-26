import "server-only";

import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";

import {
  isSkipperAuthorityGeneration,
} from "./skipper-authority-generation";

import {
  parseSkipperDatabaseInteger,
} from "./skipper-database-integer";

import {
  campaignRegistrationEnabled,
} from "./skipper-campaign-registration-claim";

import {
  inspectLockedSkipperCampaignIncomingScope,
  type SkipperCampaignIncomingScope,
} from "./skipper-campaign-incoming-scope";

import {
  inspectLockedSkipperCampaignAttemptReconciliation,
} from "./skipper-campaign-attempt-reconciliation";

import {
  SKIPPER_EMAIL_CONSENT_VERSION,
} from "@/lib/marketplace/skipper-email-verification-store";

type IncomingTransaction = Parameters<
  typeof inspectLockedSkipperCampaignIncomingScope
>[0];

type SelectedScope = Extract<
  SkipperCampaignIncomingScope,
  { status: "selected" }
>;

const PAGE_SIZE = 10;

export type CampaignConversationCursor =
  Readonly<{
    campaignRequestId: string;
    authorityGeneration: string;
    afterReservationId: string;
  }>;

export type CampaignConversationThread =
  Readonly<{
    reservationId: string;
    registrationAttemptId: string;
    registrationClaimId: string;
    outreachRunId: string;
    campaignRequestId: string;
    authorityGeneration: string;
    authorizedBy: number;
    memberId: number;
    recipientEmail: string;
    providerMessageId: string;
    providerThreadId: string;
    providerAcceptedAtMs: number;
  }>;

export type CampaignConversationPage =
  | Readonly<{
      status: "disabled" | "none";
      threads: readonly [];
      nextCursor: null;
      mailboxReadAuthorized: false;
    }>
  | Readonly<{
      status: "selected";
      scope: SelectedScope;
      threads: readonly CampaignConversationThread[];
      nextCursor: CampaignConversationCursor | null;
      mailboxReadAuthorized: false;
      replyAuthorized: false;
      notificationAuthorized: false;
      transmissionAuthorized: false;
    }>;

function selectionEnabled(): boolean {
  return (
    campaignRegistrationEnabled() &&
    process.env.SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED
      === "true" &&
    process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED
      === "true"
  );
}

function reservationIdValid(
  value: unknown
): value is string {
  return (
    typeof value === "string" &&
    /^skipper-[a-f0-9]{64}$/.test(value)
  );
}

function normalizeCursor(
  value: unknown
): CampaignConversationCursor | null {
  if (value === null) return null;

  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Reflect.ownKeys(value).length !== 3
  ) {
    throw new Error(
      "CAMPAIGN_CONVERSATION_CURSOR_INVALID"
    );
  }

  const snapshot: Record<string, unknown> =
    Object.create(null);

  for (const field of [
    "campaignRequestId",
    "authorityGeneration",
    "afterReservationId",
  ]) {
    const descriptor =
      Object.getOwnPropertyDescriptor(
        value, field
      );

    if (
      !descriptor ||
      !descriptor.enumerable ||
      !Object.prototype.hasOwnProperty.call(
        descriptor, "value"
      )
    ) {
      throw new Error(
        "CAMPAIGN_CONVERSATION_CURSOR_INVALID"
      );
    }

    snapshot[field] = descriptor.value;
  }

  const {
    campaignRequestId,
    authorityGeneration,
    afterReservationId,
  } = snapshot;

  if (
    !isSkipperAuthorityGeneration(campaignRequestId) ||
    !isSkipperAuthorityGeneration(authorityGeneration) ||
    campaignRequestId === authorityGeneration ||
    !reservationIdValid(afterReservationId)
  ) {
    throw new Error(
      "CAMPAIGN_CONVERSATION_CURSOR_INVALID"
    );
  }

  return Object.freeze({
    campaignRequestId,
    authorityGeneration,
    afterReservationId,
  });
}

/**
 * Discover a bounded page of confirmed campaign threads.
 *
 * Requires caller-owned transaction, incoming_sync
 * scheduler ownership and current persisted campaign scope.
 *
 * Only the original, reconciled registration transmission
 * can establish an eligible campaign conversation.
 *
 * No mailbox read, decryption, provider request, reply,
 * notification, independent connection or mutation.
 */
export async function
inspectLockedSkipperCampaignConversationThreads(
  transaction: IncomingTransaction,
  runId: string,
  cursor: CampaignConversationCursor | null = null,
  signal?: AbortSignal
): Promise<CampaignConversationPage> {
  signal?.throwIfAborted();

  if (!isSkipperAuthorityGeneration(runId)) {
    throw new Error(
      "CAMPAIGN_CONVERSATION_RUN_INVALID"
    );
  }

  const reviewedCursor = normalizeCursor(cursor);

  const adminUsername =
    (process.env.ADMIN_USERNAME ?? "").trim();

  const scope =
    await inspectLockedSkipperCampaignIncomingScope(
      transaction,
      runId,
      "incoming_sync",
      signal
    );

  signal?.throwIfAborted();

  if (
    scope.status === "disabled" ||
    scope.status === "none"
  ) {
    return Object.freeze({
      status: scope.status,
      threads: Object.freeze([] as const),
      nextCursor: null,
      mailboxReadAuthorized: false as const,
    });
  }

  function assertSelectionEnabled() {
    signal?.throwIfAborted();

    if (
      !selectionEnabled() ||
      !adminUsername ||
      (process.env.ADMIN_USERNAME ?? "").trim()
        !== adminUsername
    ) {
      throw new Error(
        "CAMPAIGN_CONVERSATION_SELECTION_DISABLED"
      );
    }
  }

  assertSelectionEnabled();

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
    scope.ownershipReleaseAllowed !== false
  ) {
    throw new Error(
      "CAMPAIGN_CONVERSATION_SCOPE_UNVERIFIED"
    );
  }

  if (
    reviewedCursor &&
    (
      reviewedCursor.campaignRequestId !==
        scope.campaignRequestId ||
      reviewedCursor.authorityGeneration !==
        scope.authorityGeneration
    )
  ) {
    throw new Error(
      "CAMPAIGN_CONVERSATION_CURSOR_STALE"
    );
  }

  const reconciliation =
    await inspectLockedSkipperCampaignAttemptReconciliation(
      transaction,
      runId,
      signal
    );

  assertSelectionEnabled();

  if (
    !reconciliation ||
    reconciliation.runId !== runId ||
    reconciliation.ownershipVerified !== true ||
    reconciliation.schedulerLockedInTransaction !== true ||
    reconciliation.unresolvedAttemptsPresent !== false ||
    reconciliation.transmissionAuthorized !== false ||
    reconciliation.automaticRetryAllowed !== false ||
    reconciliation.ownershipReleaseAllowed !== false
  ) {
    throw new Error(
      "CAMPAIGN_CONVERSATION_RECONCILIATION_REQUIRED"
    );
  }

  const after =
    reviewedCursor?.afterReservationId ?? "";

  const [rows] =
    await transaction.execute(sql`
      SELECT
        j.reservationId,
        j.attemptId AS registrationAttemptId,
        j.registrationClaimId,
        j.campaignRunId AS outreachRunId,
        j.campaignRequestId,
        j.authorityGeneration,
        j.authorizedBy,
        j.memberId,
        r.recipientEmail,
        j.providerMessageId,
        j.providerThreadId,

        FLOOR(
          UNIX_TIMESTAMP(j.providerAcceptedAt) * 1000
        ) AS providerAcceptedAtMs

      FROM skipper_campaign_transmission_attempts j

      INNER JOIN skipper_registration_outreach_queue q
        ON q.memberId = j.memberId
        AND BINARY q.campaignRunId =
            BINARY j.campaignRunId
        AND BINARY q.campaignRequestId =
            BINARY j.campaignRequestId
        AND BINARY q.authorityGeneration =
            BINARY j.authorityGeneration
        AND BINARY q.claimId =
            BINARY j.registrationClaimId
        AND BINARY q.reservationId =
            BINARY j.reservationId

      INNER JOIN email_notifications outbound
        ON BINARY outbound.id =
            BINARY j.reservationId
        AND outbound.userId = j.memberId

      INNER JOIN skipper_campaign_recipients r
        ON BINARY r.requestId =
            BINARY j.campaignRequestId
        AND r.memberId = j.memberId

      INNER JOIN marketplace_users member
        ON member.id = j.memberId

      INNER JOIN skipper_autonomous_correspondence_enrollments enrollment
        ON enrollment.memberId = member.id

      INNER JOIN skipper_correspondence_preferences preferences
        ON preferences.memberId = member.id

      INNER JOIN skipper_email_verifications verification
        ON verification.memberId = member.id

      WHERE BINARY j.campaignRequestId =
            BINARY ${scope.campaignRequestId}

        AND BINARY j.authorityGeneration =
            BINARY ${scope.authorityGeneration}

        AND j.authorizedBy = ${scope.authorizedBy}

        AND j.status = 'provider_accepted'
        AND j.journalVersion = 1
        AND j.campaignMetadataVersion = 2

        AND j.providerMessageId IS NOT NULL
        AND j.providerThreadId IS NOT NULL

        AND j.providerAcceptedAt >=
            FROM_UNIXTIME(${scope.authorizedAfter})

        AND j.providerAcceptedAt <
            FROM_UNIXTIME(${scope.expiresAt})

        AND j.providerAcceptedAt <= UTC_TIMESTAMP(6)

        AND q.status = 'sent'
        AND q.completedAt IS NOT NULL

        AND outbound.emailType = 'SKIPPER_OUTREACH'
        AND outbound.status = 'SENT'
        AND outbound.sentAt IS NOT NULL

        AND BINARY outbound.recipientEmail =
            BINARY r.recipientEmail

        AND BINARY member.email =
            BINARY r.recipientEmail

        AND enrollment.revokedAt IS NULL
        AND enrollment.enrolledAt <= UTC_TIMESTAMP()

        AND enrollment.consentVersion =
            ${SKIPPER_EMAIL_CONSENT_VERSION}

        AND BINARY enrollment.recipientEmail =
            BINARY r.recipientEmail

        AND preferences.suppressedAt IS NULL
        AND preferences.consentRecordedAt IS NOT NULL
        AND preferences.consentRecordedAt <= UTC_TIMESTAMP()

        AND preferences.consentRecordedAt =
            enrollment.consentRecordedAt

        AND BINARY preferences.recipientEmail =
            BINARY r.recipientEmail

        AND verification.revokedAt IS NULL
        AND verification.consumedAt IS NOT NULL

        AND verification.createdAt <=
            verification.consumedAt

        AND verification.consumedAt <
            verification.expiresAt

        AND verification.consumedAt <=
            enrollment.enrolledAt

        AND verification.consentVersion =
            enrollment.consentVersion

        AND enrollment.consentRecordedAt <=
            verification.createdAt

        AND BINARY verification.recipientEmail =
            BINARY r.recipientEmail

        AND NOT EXISTS (
          SELECT 1
          FROM marketplace_users duplicateMember
          WHERE duplicateMember.id <> member.id
            AND BINARY LOWER(TRIM(duplicateMember.email)) =
                BINARY r.recipientEmail
        )

        AND NOT EXISTS (
          SELECT 1
          FROM skipper_campaign_transmission_attempts otherAttempt

          WHERE BINARY otherAttempt.reservationId <>
                BINARY j.reservationId

            AND BINARY otherAttempt.providerThreadId =
                BINARY j.providerThreadId
        )

        AND NOT EXISTS (
          SELECT 1
          FROM email_notifications history

          WHERE BINARY history.id <>
                BINARY j.reservationId

            AND history.emailType = 'SKIPPER_OUTREACH'
            AND history.status = 'SENT'

            AND BINARY (
              CASE
                WHEN JSON_VALID(history.metadata)
                THEN JSON_UNQUOTE(
                  JSON_EXTRACT(
                    history.metadata,
                    '$.gmailThreadId'
                  )
                )
                ELSE NULL
              END
            ) = BINARY j.providerThreadId
        )

        AND BINARY j.reservationId > BINARY ${after}

      ORDER BY j.reservationId ASC

      LIMIT 11
      FOR UPDATE
    `);

  assertSelectionEnabled();

  if (
    !Array.isArray(rows) ||
    rows.length > PAGE_SIZE + 1
  ) {
    throw new Error(
      "CAMPAIGN_CONVERSATION_PAGE_INVALID"
    );
  }

  const threads: CampaignConversationThread[] = [];

  const members = new Set<number>();
  const addresses = new Set<string>();
  const providerThreads = new Set<string>();
  const attempts = new Set<string>();
  const claims = new Set<string>();

  let previousReservation = after;

  for (const value of rows) {
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value)
    ) {
      throw new Error(
        "CAMPAIGN_CONVERSATION_THREAD_INVALID"
      );
    }

    const row = value as Record<string, unknown>;

    const {
      reservationId,
      registrationAttemptId,
      registrationClaimId,
      outreachRunId,
      campaignRequestId,
      authorityGeneration,
      recipientEmail,
      providerMessageId,
      providerThreadId,
    } = row;

    const memberId =
      parseSkipperDatabaseInteger(row.memberId);

    const authorizedBy =
      parseSkipperDatabaseInteger(row.authorizedBy);

    const providerAcceptedAtMs =
      parseSkipperDatabaseInteger(
        row.providerAcceptedAtMs
      );

    if (
      !reservationIdValid(reservationId) ||
      reservationId <= previousReservation ||

      !isSkipperAuthorityGeneration(
        registrationAttemptId
      ) ||
      !isSkipperAuthorityGeneration(
        registrationClaimId
      ) ||
      !isSkipperAuthorityGeneration(outreachRunId) ||

      campaignRequestId !== scope.campaignRequestId ||
      authorityGeneration !== scope.authorityGeneration ||

      new Set([
        runId,
        outreachRunId,
        registrationAttemptId,
        registrationClaimId,
        campaignRequestId,
        authorityGeneration
      ]).size !== 6 ||

      authorizedBy !== scope.authorizedBy ||

      !Number.isSafeInteger(memberId) ||
      memberId <= 0 ||

      typeof recipientEmail !== "string" ||
      recipientEmail.length > 254 ||
      recipientEmail !==
        recipientEmail.trim().toLowerCase() ||

      !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,63}$/
        .test(recipientEmail) ||

      typeof providerMessageId !== "string" ||
      !/^[A-Za-z0-9_-]{1,191}$/
        .test(providerMessageId) ||

      typeof providerThreadId !== "string" ||
      !/^[A-Za-z0-9_-]{1,191}$/
        .test(providerThreadId) ||

      !Number.isSafeInteger(providerAcceptedAtMs) ||
      providerAcceptedAtMs <
        scope.authorizedAfter * 1000 ||
      providerAcceptedAtMs >=
        scope.expiresAt * 1000
    ) {
      throw new Error(
        "CAMPAIGN_CONVERSATION_THREAD_INVALID"
      );
    }

    const expectedReservationId =
      "skipper-" + createHash("sha256")
        .update(JSON.stringify([
          memberId,
          "initial"
        ]))
        .digest("hex");

    if (
      reservationId !== expectedReservationId ||
      members.has(memberId) ||
      addresses.has(recipientEmail) ||
      providerThreads.has(providerThreadId) ||
      attempts.has(registrationAttemptId) ||
      claims.has(registrationClaimId)
    ) {
      throw new Error(
        "CAMPAIGN_CONVERSATION_THREAD_AMBIGUOUS"
      );
    }

    members.add(memberId);
    addresses.add(recipientEmail);
    providerThreads.add(providerThreadId);
    attempts.add(registrationAttemptId);
    claims.add(registrationClaimId);

    previousReservation = reservationId;

    threads.push(Object.freeze({
      reservationId,
      registrationAttemptId,
      registrationClaimId,
      outreachRunId,
      campaignRequestId: scope.campaignRequestId,
      authorityGeneration: scope.authorityGeneration,
      authorizedBy,
      memberId,
      recipientEmail,
      providerMessageId,
      providerThreadId,
      providerAcceptedAtMs,
    }));
  }

  assertSelectionEnabled();

  const page = Object.freeze(
    threads.slice(0, PAGE_SIZE)
  );

  const nextCursor =
    threads.length > PAGE_SIZE
      ? Object.freeze({
          campaignRequestId: scope.campaignRequestId,
          authorityGeneration: scope.authorityGeneration,
          afterReservationId:
            page[page.length - 1].reservationId,
        })
      : null;

  return Object.freeze({
    status: "selected" as const,
    scope,
    threads: page,
    nextCursor,
    mailboxReadAuthorized: false as const,
    replyAuthorized: false as const,
    notificationAuthorized: false as const,
    transmissionAuthorized: false as const,
  });
}
