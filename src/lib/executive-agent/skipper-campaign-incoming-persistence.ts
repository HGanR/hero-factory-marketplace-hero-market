
import {
  captureCampaignDatabaseBinding,
  campaignDatabaseBindingIsCurrent,
} from "./skipper-campaign-database-binding";
import "server-only";

import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import {
  campaignExecutiveNotificationsEnabled,
  recordLockedSkipperCampaignExecutiveNotification,
} from "./skipper-campaign-executive-notification";

import {
  campaignRegistrationEnabled,
} from "./skipper-campaign-registration-claim";

import {
  withSkipperCorrespondenceDb,
} from "./skipper-correspondence-db";

import {
  getSkipperGoogleConfig,
} from "./skipper-google-config";

import {
  normalizeCorrespondenceAddress,
} from "./skipper-correspondence-identity";

import {
  inspectLockedSkipperCampaignIncomingPersistenceAuthorization,
} from "./skipper-campaign-incoming-persistence-authorization";

import {
  deriveSkipperCampaignIncomingId,
  normalizeSkipperIncomingMessageOwnership,
  acquireSkipperIncomingMessageOwnership,
} from "./skipper-incoming-message-ownership";

import {
  assertSkipperCampaignHistoricalOwnership,
} from "./skipper-campaign-historical-ownership";

import {
  normalizeSkipperCampaignIncomingBinding,
} from "./skipper-campaign-incoming-encryption-binding";

import {
  encryptSkipperCampaignIncomingContent,
} from "./skipper-campaign-incoming-content-envelope";

import type {
  CommittedCampaignConversationSelection,
} from "./skipper-campaign-conversation-selection";

import type {
  CampaignConversationCursor,
} from "./skipper-campaign-conversation-threads";

import type {
  CampaignMessageContentGatewayReceipt,
} from "./skipper-campaign-message-content-gateway";

const DEADLINE_MS = 10000;

const FLAGS = [
  "SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED",
  "SKIPPER_CORRESPONDENCE_SYNC_ENABLED",
  "SKIPPER_CAMPAIGN_THREAD_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_HEADER_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_CONTENT_GATEWAY_ENABLED",
  "SKIPPER_INCOMING_MESSAGE_OWNERSHIP_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_PERSISTENCE_ENABLED",
] as const;

const RESTRICTED = {
  replyAuthorized: false,
  notificationAuthorized: false,
  transmissionAuthorized: false,
  ownershipReleaseAllowed: false,
  automaticRetryAllowed: false,
} as const;

export type CampaignIncomingPersistenceReceipt =
  Readonly<{
    id: string;
    campaignRequestId: string;
    authorityGeneration: string;
    incomingRunId: string;
    memberId: number;
    providerMessageId: string;
    persistenceConfirmed: true;
    commitConfirmed: true;
    untrustedContent: true;
    replyAuthorized: false;
    notificationAuthorized: false;
    transmissionAuthorized: false;
    ownershipReleaseAllowed: false;
    automaticRetryAllowed: false;
  }>;

function enabled(): boolean {
  return (
    campaignRegistrationEnabled() &&
    FLAGS.every(flag => process.env[flag] === "true")
  );
}

function configuration() {
  const config = getSkipperGoogleConfig();

  return Object.freeze({
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    agentId: config.agentId,
    mailbox: config.mailbox.trim().toLowerCase(),
    redirectUri: config.redirectUri,
    scopes: JSON.stringify(config.scopes),
  });
}

function sameRecord(
  actual: unknown,
  expected: object
): boolean {
  if (
    !actual ||
    typeof actual !== "object" ||
    !Object.isFrozen(actual) ||
    Reflect.ownKeys(actual).length !==
      Reflect.ownKeys(expected).length
  ) return false;

  return Reflect.ownKeys(expected).every(key => {
    const a = Object.getOwnPropertyDescriptor(
      actual, key
    );
    const b = Object.getOwnPropertyDescriptor(
      expected, key
    );

    return (
      !!a &&
      !!b &&
      a.enumerable === true &&
      b.enumerable === true &&
      Object.prototype.hasOwnProperty.call(a, "value") &&
      Object.prototype.hasOwnProperty.call(b, "value") &&
      Object.is(a.value, b.value)
    );
  });
}

function denied(value: {
  replyAuthorized: boolean;
  notificationAuthorized: boolean;
  transmissionAuthorized: boolean;
  ownershipReleaseAllowed: boolean;
}): boolean {
  return (
    value.replyAuthorized === false &&
    value.notificationAuthorized === false &&
    value.transmissionAuthorized === false &&
    value.ownershipReleaseAllowed === false
  );
}

function readbackMatches(
  row: unknown,
  expected: Record<string, string | number>
): boolean {
  if (!row || typeof row !== "object") return false;

  return Object.entries(expected).every(
    ([field, value]) => {
      const descriptor =
        Object.getOwnPropertyDescriptor(row, field);

      if (
        !descriptor ||
        !Object.prototype.hasOwnProperty.call(
          descriptor, "value"
        )
      ) return false;

      const actual = descriptor.value;

      return (
        actual === value ||
        (
          typeof value === "number" &&
          typeof actual === "string" &&
          actual === String(value)
        )
      );
    }
  );
}

/**
 * Persist one encrypted campaign message.
 *
 * Authorization, ownership acquisition, historical
 * conflict exclusion, insertion and readback execute
 * inside the same database transaction.
 *
 * Duplicate records are rejected, never overwritten.
 * Unconfirmed commits must not be automatically retried.
 *
 * No provider access, reply transmission or ownership release.
 * An explicitly authorized executive notice is recorded atomically with
 * the encrypted message, not sent to an email address.
 */
export async function persistSkipperCampaignIncoming(
  selection: CommittedCampaignConversationSelection,
  reservationId: string,
  receipt: CampaignMessageContentGatewayReceipt,
  cursor: CampaignConversationCursor | null = null,
  parentSignal?: AbortSignal
): Promise<CampaignIncomingPersistenceReceipt> {
  parentSignal?.throwIfAborted();

  const reject = (): never => {
    throw new Error(
      "CAMPAIGN_INCOMING_PERSISTENCE_UNCONFIRMED"
    );
  };

  if (!enabled()) return reject();

  const adminUsername =
    (process.env.ADMIN_USERNAME ?? "").trim();

  if (!adminUsername) return reject();

  const config = configuration();
  const databaseUrl = captureCampaignDatabaseBinding();

  if (
    normalizeCorrespondenceAddress(config.mailbox)
      !== config.mailbox ||
    !/^[A-Za-z0-9_.:-]{1,191}$/.test(config.agentId) ||
    !receipt ||
    !Object.isFrozen(receipt) ||
    !receipt.identity ||
    !Object.isFrozen(receipt.identity) ||
    !receipt.subject ||
    !Object.isFrozen(receipt.subject) ||
    !receipt.body ||
    !Object.isFrozen(receipt.body)
  ) return reject();

  const mailboxKey = createHash("sha256")
    .update(config.mailbox, "utf8")
    .digest("hex");

  const deadline = AbortSignal.timeout(DEADLINE_MS);

  const signal = parentSignal
    ? AbortSignal.any([parentSignal, deadline])
    : deadline;

  function assertCurrent(): void {
    signal.throwIfAborted();

    if (
      !enabled() ||
      (process.env.ADMIN_USERNAME ?? "").trim()
        !== adminUsername ||
      !sameRecord(configuration(), config) || !campaignDatabaseBindingIsCurrent(databaseUrl)
    ) reject();
  }

  const observed: {
    evidence?: Readonly<{
      id: string;
      campaignRequestId: string;
      authorityGeneration: string;
      incomingRunId: string;
      memberId: number;
      providerMessageId: string;
      expiresAt: number;
    }>;
  } = {};

  assertCurrent();

  try {
    const committed = await withSkipperCorrespondenceDb(
      signal,
      db => db.transaction(async transaction => {
        assertCurrent();

        const authorization =
          await inspectLockedSkipperCampaignIncomingPersistenceAuthorization(
            transaction,
            selection,
            reservationId,
            cursor,
            signal
          );

        assertCurrent();

        if (
          !authorization ||
          !Object.isFrozen(authorization) ||
          authorization.persistedAuthorizationConfirmed
            !== true ||
          authorization.conversationLockedInTransaction
            !== true ||
          authorization.schedulerLockedInTransaction
            !== true ||
          authorization.persistenceAuthorized !== false ||
          authorization.commitConfirmed !== false ||
          authorization.mailboxReadAuthorized !== false ||
          !denied(authorization) ||
          !Object.isFrozen(authorization.scope) ||
          !Object.isFrozen(authorization.thread)
        ) return reject();

        const { scope, thread } = authorization;
        // Never silently discard an explicitly requested executive notice.
        // A notification-only campaign does not require reply permission.
        if (typeof scope.notificationsEnabled !== "boolean") return reject();
        const notify = scope.notificationsEnabled;
        if (notify && !campaignExecutiveNotificationsEnabled()) return reject();

        function assertAuthorityCurrent(): void {
          assertCurrent();

          const now = Math.floor(Date.now() / 1000);

          if (
            scope.stage !== "incoming_sync" ||
            (notify && !campaignExecutiveNotificationsEnabled()) ||
            scope.authorizedAfter > now ||
            scope.expiresAt <= now ||
            scope.campaignRunId !==
              authorization.campaignRunId ||
            thread.campaignRequestId !==
              scope.campaignRequestId ||
            thread.authorityGeneration !==
              scope.authorityGeneration ||
            thread.authorizedBy !== scope.authorizedBy ||
            thread.reservationId !== reservationId
          ) reject();
        }

        assertAuthorityCurrent();

        const providerMessageId =
          receipt.identity.providerMessageId;

        const binding =
          normalizeSkipperCampaignIncomingBinding({
            id: deriveSkipperCampaignIncomingId(
              mailboxKey,
              providerMessageId
            ),
            mailboxKey,
            agentId: config.agentId,
            campaignRequestId: scope.campaignRequestId,
            authorityGeneration: scope.authorityGeneration,
            incomingRunId: authorization.campaignRunId,
            outboundReservationId: thread.reservationId,
            registrationAttemptId:
              thread.registrationAttemptId,
            authorizedBy: thread.authorizedBy,
            memberId: thread.memberId,
            providerMessageId,
            providerThreadId: thread.providerThreadId,
            originalProviderMessageId:
              thread.providerMessageId,
            receivedAtMs: receipt.identity.internalDateMs,
            providerAcceptedAtMs:
              thread.providerAcceptedAtMs,
          });

        if (
          !binding ||
          binding.receivedAtMs > Date.now() ||
          binding.receivedAtMs >= scope.expiresAt * 1000
        ) return reject();

        const encrypted =
          encryptSkipperCampaignIncomingContent(
            binding,
            receipt,
            thread.recipientEmail,
            config.mailbox
          );

        if (
          !encrypted ||
          !Object.isFrozen(encrypted) ||
          encrypted.id !== binding.id ||
          encrypted.encryptionBindingVersion !== 1 ||
          encrypted.contentVersion !== 1 ||
          encrypted.senderAddressMatched !== true ||
          encrypted.cryptographicAuthenticationVerified
            !== false ||
          encrypted.untrustedContent !== true ||
          encrypted.persistenceAuthorized !== false ||
          encrypted.commitConfirmed !== false ||
          !denied(encrypted) ||
          typeof encrypted.contentEncrypted !== "string" ||
          encrypted.contentEncrypted.length > 350000 ||
          !/^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]+$/
            .test(encrypted.contentEncrypted)
        ) return reject();

        const ownership =
          normalizeSkipperIncomingMessageOwnership({
            mailboxKey: binding.mailboxKey,
            agentId: binding.agentId,
            providerMessageId: binding.providerMessageId,
            providerThreadId: binding.providerThreadId,
            ownerKind: "campaign",
            ownerRecordId: binding.id,
            campaignRequestId: binding.campaignRequestId,
          });

        if (!ownership) return reject();

        assertAuthorityCurrent();

        const acquired =
          await acquireSkipperIncomingMessageOwnership(
            transaction,
            ownership,
            signal
          );

        assertAuthorityCurrent();

        if (
          !acquired ||
          !Object.isFrozen(acquired) ||
          !sameRecord(acquired.ownership, ownership) ||
          acquired.ownershipConfirmedInTransaction !== true ||
          acquired.commitConfirmed !== false ||
          !denied(acquired)
        ) return reject();

        const historical =
          await assertSkipperCampaignHistoricalOwnership(
            transaction,
            ownership,
            signal
          );

        assertAuthorityCurrent();

        if (
          !historical ||
          !Object.isFrozen(historical) ||
          !sameRecord(historical.ownership, ownership) ||
          historical.historicalLegacyConflictExcluded
            !== true ||
          historical.checkedInTransaction !== true ||
          historical.commitConfirmed !== false ||
          historical.persistenceAuthorized !== false ||
          !denied(historical)
        ) return reject();

        const row = Object.freeze({
          ...binding,
          contentEncrypted: encrypted.contentEncrypted,
          encryptionBindingVersion: 1,
          contentVersion: 1,
          senderAddressMatched: 1,
          cryptographicAuthenticationVerified: 0,
          untrustedContent: 1,
        });

        const inserted = await transaction.execute(sql`
          INSERT INTO
            skipper_campaign_incoming_correspondence (
              id,
              mailboxKey,
              agentId,
              campaignRequestId,
              authorityGeneration,
              incomingRunId,
              outboundReservationId,
              registrationAttemptId,
              authorizedBy,
              memberId,
              providerMessageId,
              providerThreadId,
              originalProviderMessageId,
              receivedAtMs,
              providerAcceptedAtMs,
              contentEncrypted,
              encryptionBindingVersion,
              contentVersion,
              senderAddressMatched,
              cryptographicAuthenticationVerified,
              untrustedContent,
              createdAt
            )
          VALUES (
            ${row.id},
            ${row.mailboxKey},
            ${row.agentId},
            ${row.campaignRequestId},
            ${row.authorityGeneration},
            ${row.incomingRunId},
            ${row.outboundReservationId},
            ${row.registrationAttemptId},
            ${row.authorizedBy},
            ${row.memberId},
            ${row.providerMessageId},
            ${row.providerThreadId},
            ${row.originalProviderMessageId},
            ${row.receivedAtMs},
            ${row.providerAcceptedAtMs},
            ${row.contentEncrypted},
            1, 1, 1, 0, 1,
            UTC_TIMESTAMP(6)
          )
        `);

        assertAuthorityCurrent();

        const header = Array.isArray(inserted)
          ? inserted[0]
          : null;

        if (
          !header ||
          typeof header !== "object" ||
          !("affectedRows" in header) ||
          header.affectedRows !== 1
        ) return reject();

        const selected = await transaction.execute(sql`
          SELECT
            id,
            mailboxKey,
            agentId,
            campaignRequestId,
            authorityGeneration,
            incomingRunId,
            outboundReservationId,
            registrationAttemptId,
            authorizedBy,
            memberId,
            providerMessageId,
            providerThreadId,
            originalProviderMessageId,
            receivedAtMs,
            providerAcceptedAtMs,
            contentEncrypted,
            encryptionBindingVersion,
            contentVersion,
            senderAddressMatched,
            cryptographicAuthenticationVerified,
            untrustedContent
          FROM skipper_campaign_incoming_correspondence
          WHERE id = ${row.id}
          LIMIT 2
          FOR UPDATE
        `);

        assertAuthorityCurrent();

        const rows = Array.isArray(selected)
          ? selected[0]
          : null;

        if (
          !Array.isArray(rows) ||
          rows.length !== 1 ||
          !readbackMatches(rows[0], row)
        ) return reject();

        if (notify) {
          const notice = await recordLockedSkipperCampaignExecutiveNotification(transaction,scope,binding,signal);
          assertAuthorityCurrent();
          if (!notice || !Object.isFrozen(notice) ||
              notice.incomingId !== binding.id || notice.adminUserId !== binding.authorizedBy ||
              notice.notificationRecordedInTransaction !== true || notice.commitConfirmed !== false ||
              notice.notificationAuthorized !== false || notice.transmissionAuthorized !== false) return reject();
        }

        const evidence = Object.freeze({
          id: binding.id,
          campaignRequestId: binding.campaignRequestId,
          authorityGeneration: binding.authorityGeneration,
          incomingRunId: binding.incomingRunId,
          memberId: binding.memberId,
          providerMessageId: binding.providerMessageId,
          expiresAt: scope.expiresAt,
        });

        assertAuthorityCurrent();

        observed.evidence = evidence;

        return evidence;
      })
    );

    assertCurrent();

    if (
      !observed.evidence ||
      committed !== observed.evidence ||
      committed.expiresAt <= Math.floor(Date.now() / 1000)
    ) return reject();

    return Object.freeze({
      id: committed.id,
      campaignRequestId: committed.campaignRequestId,
      authorityGeneration: committed.authorityGeneration,
      incomingRunId: committed.incomingRunId,
      memberId: committed.memberId,
      providerMessageId: committed.providerMessageId,
      persistenceConfirmed: true as const,
      commitConfirmed: true as const,
      untrustedContent: true as const,
      ...RESTRICTED,
    });
  } catch {
    // Do not expose SQL, ciphertext, credentials,
    // message content or uncertain provider identifiers.
    // An unconfirmed outcome is not proof of rollback.
    return reject();
  }
}
