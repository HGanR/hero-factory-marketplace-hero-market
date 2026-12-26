import "server-only";

import { createHash } from "node:crypto";

import {
  campaignRegistrationEnabled,
} from "./skipper-campaign-registration-claim";

import {
  normalizeSkipperCampaignActiveTransmissionAuthority,
  verifySkipperCampaignActiveTransmissionAuthority,
  type SkipperCampaignActiveTransmissionAuthority,
} from "./skipper-campaign-active-transmission-authority";

import {
  reserveSkipperCampaignRegistration,
} from "./skipper-campaign-registration-reservation";

import {
  recordSkipperCampaignTransmissionAttempt,
} from "./skipper-campaign-transmission-attempt";

import {
  inspectLockedSkipperCampaignDispatchEvidence,
} from "./skipper-campaign-dispatch-evidence";

import {
  accountSkipperCampaignProviderAcceptance,
  type CampaignProviderAcceptanceReceipt,
} from "./skipper-campaign-provider-acceptance";

import {
  withSkipperCorrespondenceDb,
} from "./skipper-correspondence-db";

import {
  getSkipperGoogleConfig,
} from "./skipper-google-config";

import {
  getValidSkipperGoogleAccessToken,
} from "@/lib/agent-plugins/google-token";

import {
  readSkipperBoundedJson,
} from "./skipper-bounded-json";

import {
  isSkipperAuthorityGeneration,
} from "./skipper-authority-generation";

const PROFILE_TIMEOUT_MS = 10000;
const DISPATCH_BOUNDARY_TIMEOUT_MS = 30000;
const PROVIDER_TIMEOUT_MS = 20000;
const RESPONSE_LIMIT_BYTES = 65536;

type AcceptedProviderResponse = Readonly<{
  id: string;
  threadId: string;
}>;

function executionEnabled(): boolean {
  return campaignRegistrationEnabled() &&
    process.env.SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED
      === "true";
}

function boundedSignal(
  duration: number,
  parent?: AbortSignal
): AbortSignal {
  parent?.throwIfAborted();

  const deadline = AbortSignal.timeout(duration);

  return parent
    ? AbortSignal.any([parent, deadline])
    : deadline;
}

function matchesAuthority(
  input: unknown,
  authority: SkipperCampaignActiveTransmissionAuthority
): boolean {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) return false;

  const row = input as Record<string, unknown>;

  return (
    row.campaignRunId === authority.campaignRunId &&
    row.campaignRequestId === authority.campaignRequestId &&
    row.authorityGeneration === authority.authorityGeneration &&
    row.registrationClaimId === authority.registrationClaimId &&
    row.adminUserId === authority.adminUserId &&
    row.approvalId === authority.approvalId &&
    row.memberId === authority.memberId &&
    row.recipientEmail === authority.recipientEmail
  );
}

function matchesBinding(
  input: unknown,
  authority: SkipperCampaignActiveTransmissionAuthority
): boolean {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) return false;

  const row = input as Record<string, unknown>;

  return (
    row.campaignRunId === authority.campaignRunId &&
    row.campaignRequestId === authority.campaignRequestId &&
    row.authorityGeneration === authority.authorityGeneration &&
    row.registrationClaimId === authority.registrationClaimId &&
    row.memberId === authority.memberId
  );
}

function normalizeProviderAcceptance(
  input: unknown
): AcceptedProviderResponse | null {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) return null;

  const row = input as Record<string, unknown>;

  const id = row.id;
  const threadId = row.threadId;

  if (
    typeof id !== "string" ||
    !/^[A-Za-z0-9_-]{1,191}$/.test(id) ||

    typeof threadId !== "string" ||
    !/^[A-Za-z0-9_-]{1,191}$/.test(threadId)
  ) return null;

  return Object.freeze({
    id,
    threadId,
  });
}

/**
 * Internal, single-invocation campaign transmission.
 *
 * No caller-supplied reservation, transmission receipt,
 * token, subject, body, provider response or transport.
 *
 * Requires separate explicit activation.
 *
 * This coordinator has no public API or worker consumer
 * until isolated validation and release authorization.
 *
 * A fresh committed attempt is mandatory. Existing
 * attempts are never resumed or reused for transmission.
 *
 * Final locked verification and provider I/O share
 * a bounded cancellation signal. The database connection
 * helper is used directly so its deadline is also visible
 * to the provider request.
 *
 * Any ambiguous outcome requires reconciliation.
 * No automatic retry, alternate mailbox, fallback
 * authority or scheduler ownership release.
 */
export async function executeSkipperCampaignSingleTransmission(
  authorityInput: unknown,
  signal?: AbortSignal
): Promise<CampaignProviderAcceptanceReceipt | null> {
  signal?.throwIfAborted();

  if (!executionEnabled()) return null;

  const authority =
    normalizeSkipperCampaignActiveTransmissionAuthority(
      authorityInput
    );

  if (!authority) return null;

  const assertEnabled = () => {
    signal?.throwIfAborted();

    if (!executionEnabled()) {
      throw new Error(
        "CAMPAIGN_PROVIDER_EXECUTION_DISABLED"
      );
    }
  };

  // 1. Early authority verification: avoid contacting
  // the mailbox for invalid or obsolete campaign claims.

  const verified =
    await verifySkipperCampaignActiveTransmissionAuthority(
      authority,
      signal
    );

  assertEnabled();

  if (
    !verified ||
    !matchesAuthority(verified, authority)
  ) return null;

  // 2. Establish dedicated mailbox identity before
  // creating a reservation or consuming an attempt.

  const originalConfig = getSkipperGoogleConfig();

  const config = Object.freeze({
    clientId: originalConfig.clientId,
    clientSecret: originalConfig.clientSecret,
    agentId: originalConfig.agentId,
    mailbox: originalConfig.mailbox.trim().toLowerCase(),
    redirectUri: originalConfig.redirectUri,
  });

  if (
    !config.mailbox ||
    !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/
      .test(config.mailbox) ||
    /[\x00-\x1f\x7f]/.test(config.mailbox)
  ) return null;

  const assertMailboxConfiguration = () => {
    const current = getSkipperGoogleConfig();

    if (
      current.clientId !== config.clientId ||
      current.clientSecret !== config.clientSecret ||
      current.agentId !== config.agentId ||
      current.mailbox.trim().toLowerCase()
        !== config.mailbox ||
      current.redirectUri !== config.redirectUri
    ) {
      throw new Error(
        "CAMPAIGN_PROVIDER_MAILBOX_CHANGED"
      );
    }
  };

  const token =
    await getValidSkipperGoogleAccessToken(signal);

  assertEnabled();
  assertMailboxConfiguration();

  if (
    typeof token !== "string" ||
    !token.trim() ||
    /[\x00-\x1f\x7f]/.test(token)
  ) return null;

  const profileSignal = boundedSignal(
    PROFILE_TIMEOUT_MS,
    signal
  );

  const profileResponse = await fetch(
    "https://gmail.googleapis.com/gmail/v1/users/me/profile",
    {
      method: "GET",
      headers: {
        Authorization: "Bearer " + token,
      },
      cache: "no-store",
      redirect: "error",
      signal: profileSignal,
    }
  );

  if (!profileResponse.ok) {
    throw new Error(
      "CAMPAIGN_PROVIDER_MAILBOX_UNAVAILABLE"
    );
  }

  const profile = await readSkipperBoundedJson(
    profileResponse,
    RESPONSE_LIMIT_BYTES,
    profileSignal
  );

  profileSignal.throwIfAborted();

  if (
    !profile ||
    typeof profile !== "object" ||
    Array.isArray(profile)
  ) return null;

  const emailAddress =
    (profile as Record<string, unknown>).emailAddress;

  if (
    typeof emailAddress !== "string" ||
    emailAddress.trim().toLowerCase() !== config.mailbox
  ) return null;

  assertEnabled();
  assertMailboxConfiguration();

  // 3. Reserve exactly one approved registration message.

  const reservation =
    await reserveSkipperCampaignRegistration(
      authority,
      signal
    );

  assertEnabled();

  if (!reservation) return null;

  const expectedReservationId =
    "skipper-" + createHash("sha256")
      .update(JSON.stringify([
        authority.memberId,
        "initial"
      ]))
      .digest("hex");

  if (
    !matchesBinding(reservation, authority) ||
    reservation.reservationId !== expectedReservationId ||
    reservation.campaignMetadataVersion !== 2 ||
    reservation.commitConfirmed !== true ||
    reservation.transmissionAuthorized !== false
  ) {
    throw new Error(
      "CAMPAIGN_PROVIDER_RESERVATION_UNCONFIRMED"
    );
  }

  const reservationId = reservation.reservationId;

  assertEnabled();
  assertMailboxConfiguration();

  // 4. Obtain a new durable transmission intent.
  //
  // The underlying adapter rejects any unresolved
  // attempt and never returns an existing receipt.

  const attempt =
    await recordSkipperCampaignTransmissionAttempt(
      authority,
      reservationId,
      signal
    );

  assertEnabled();

  if (
    !attempt ||
    !matchesBinding(attempt, authority) ||
    attempt.reservationId !== reservationId ||

    typeof attempt.attemptId !== "string" ||
    !isSkipperAuthorityGeneration(attempt.attemptId) ||
    attempt.attemptId === authority.campaignRunId ||
    attempt.attemptId === authority.campaignRequestId ||
    attempt.attemptId === authority.authorityGeneration ||
    attempt.attemptId === authority.registrationClaimId ||

    typeof attempt.messageDigest !== "string" ||
    !/^[a-f0-9]{64}$/.test(attempt.messageDigest) ||

    attempt.journalVersion !== 1 ||
    attempt.campaignMetadataVersion !== 2 ||
    attempt.status !== "intent_recorded" ||
    attempt.commitConfirmed !== true ||
    attempt.transmissionAuthorized !== false ||
    attempt.automaticRetryAllowed !== false
  ) {
    throw new Error(
      "CAMPAIGN_PROVIDER_ATTEMPT_UNCONFIRMED"
    );
  }

  const state: {
    dispatchStarted: boolean;
    acceptance: AcceptedProviderResponse | null;
  } = {
    dispatchStarted: false,
    acceptance: null,
  };

  let boundaryFailed = false;

  // 5. Revalidate under transaction locks.
  //
  // The same outer deadline controls the connection
  // and the provider call. Never automatically repeat
  // the transaction callback after dispatch starts.

  const dispatchSignal = boundedSignal(
    DISPATCH_BOUNDARY_TIMEOUT_MS,
    signal
  );

  try {
    await withSkipperCorrespondenceDb(
      dispatchSignal,

      db => db.transaction(async transaction => {
        dispatchSignal.throwIfAborted();
        assertEnabled();

        const evidence =
          await inspectLockedSkipperCampaignDispatchEvidence(
            transaction,
            authority,
            attempt,
            dispatchSignal
          );

        dispatchSignal.throwIfAborted();
        assertEnabled();

        if (
          !evidence ||
          !matchesAuthority(evidence, authority) ||

          evidence.reservationId !== reservationId ||
          evidence.attemptId !== attempt.attemptId ||
          evidence.messageDigest !== attempt.messageDigest ||

          evidence.journalVersion !== 1 ||
          evidence.campaignMetadataVersion !== 2 ||
          evidence.attemptStatus !== "intent_recorded" ||

          evidence.schedulerLockedInTransaction !== true ||
          evidence.commitConfirmed !== false ||
          evidence.transmissionAuthorized !== false ||
          evidence.automaticRetryAllowed !== false ||
          evidence.ownershipReleaseAllowed !== false ||

          typeof evidence.raw !== "string" ||
          evidence.raw.length === 0 ||
          evidence.raw.length > 131072 ||
          !/^[A-Za-z0-9_-]+$/.test(evidence.raw)
        ) {
          throw new Error(
            "CAMPAIGN_PROVIDER_DISPATCH_EVIDENCE_UNAVAILABLE"
          );
        }

        assertMailboxConfiguration();

        if (state.dispatchStarted) {
          throw new Error(
            "CAMPAIGN_PROVIDER_DISPATCH_ALREADY_STARTED"
          );
        }

        const providerSignal = boundedSignal(
          PROVIDER_TIMEOUT_MS,
          dispatchSignal
        );

        const requestBody = JSON.stringify({
          raw: evidence.raw,
        });

        // Last synchronous checks before provider I/O.

        assertEnabled();
        providerSignal.throwIfAborted();

        state.dispatchStarted = true;

        // 6. Exactly one application-level send request.
        // No retry even when the outcome is uncertain.

        const response = await fetch(
          "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
          {
            method: "POST",
            headers: {
              Authorization: "Bearer " + token,
              "Content-Type": "application/json",
            },
            body: requestBody,
            cache: "no-store",
            redirect: "error",
            signal: providerSignal,
          }
        );

        if (!response.ok) {
          throw new Error(
            "CAMPAIGN_PROVIDER_ACCEPTANCE_UNCONFIRMED"
          );
        }

        const providerResult =
          await readSkipperBoundedJson(
            response,
            RESPONSE_LIMIT_BYTES,
            providerSignal
          );

        const accepted =
          normalizeProviderAcceptance(providerResult);

        if (!accepted) {
          throw new Error(
            "CAMPAIGN_PROVIDER_ACCEPTANCE_UNCONFIRMED"
          );
        }

        // Preserve positive provider evidence before
        // another cancellation or transaction check.

        state.acceptance = accepted;

        dispatchSignal.throwIfAborted();
      })
    );
  } catch {
    boundaryFailed = true;
  }

  const acceptance = state.acceptance;

  if (!state.dispatchStarted || !acceptance) {
    throw new Error(
      "CAMPAIGN_PROVIDER_RECONCILIATION_REQUIRED"
    );
  }

  // 7. Positive provider acceptance must be accounted
  // for even if cancellation or revocation has followed.
  //
  // Accounting has its own bounded database lifecycle.
  // Do not pass the cancelled transmission signal.
  //
  // This is not a second provider request.

  let accounted: CampaignProviderAcceptanceReceipt | null;

  try {
    accounted =
      await accountSkipperCampaignProviderAcceptance(
        authority,
        attempt,
        acceptance
      );
  } catch {
    throw new Error(
      "CAMPAIGN_PROVIDER_ACCOUNTING_RECONCILIATION_REQUIRED"
    );
  }

  if (
    !accounted ||
    !matchesBinding(accounted, authority) ||

    accounted.reservationId !== reservationId ||
    accounted.attemptId !== attempt.attemptId ||
    accounted.messageDigest !== attempt.messageDigest ||

    accounted.providerMessageId !== acceptance.id ||
    accounted.providerThreadId !== acceptance.threadId ||

    accounted.journalVersion !== 1 ||
    accounted.campaignMetadataVersion !== 2 ||

    accounted.attemptStatus !== "provider_accepted" ||
    accounted.notificationStatus !== "SENT" ||
    accounted.queueStatus !== "sent" ||

    accounted.commitConfirmed !== true ||
    accounted.transmissionAuthorized !== false ||
    accounted.automaticRetryAllowed !== false ||
    accounted.ownershipReleaseAllowed !== false
  ) {
    throw new Error(
      "CAMPAIGN_PROVIDER_ACCOUNTING_RECONCILIATION_REQUIRED"
    );
  }

  if (boundaryFailed) {
    // Preserve the accounted acceptance but stop
    // the scheduler for review of the failed boundary.

    throw new Error(
      "CAMPAIGN_PROVIDER_BOUNDARY_REVIEW_REQUIRED"
    );
  }

  signal?.throwIfAborted();

  return accounted;
}
