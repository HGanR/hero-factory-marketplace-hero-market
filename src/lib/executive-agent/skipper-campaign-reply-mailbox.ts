import "server-only";

import { createHash } from "node:crypto";

import {
  getSkipperGoogleConfig,
} from "./skipper-google-config";

import {
  normalizeCorrespondenceAddress,
} from "./skipper-correspondence-identity";

export type CampaignReplyMailboxIdentity = Readonly<{
  mailboxKey: string;
  agentId: string;
  configurationBound: true;
  providerIdentityVerified: false;
  mailboxReadAuthorized: false;
  recipientVerified: false;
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
    process.env.SKIPPER_CAMPAIGN_REPLY_MAILBOX_ENABLED
      === "true"
  );
}

function configuration() {
  const config = getSkipperGoogleConfig();

  const mailbox =
    config.mailbox.trim().toLowerCase();

  if (
    !mailbox ||
    mailbox.length > 320 ||
    normalizeCorrespondenceAddress(mailbox)
      !== mailbox ||
    !/^[A-Za-z0-9_.:-]{1,191}$/.test(config.agentId)
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_MAILBOX_INVALID"
    );
  }

  return Object.freeze({
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    agentId: config.agentId,
    mailbox,
    redirectUri: config.redirectUri,
    scopes: JSON.stringify(config.scopes),
  });
}

function sameConfiguration(
  first: ReturnType<typeof configuration>,
  second: ReturnType<typeof configuration>
): boolean {
  return (
    first.clientId === second.clientId &&
    first.clientSecret === second.clientSecret &&
    first.agentId === second.agentId &&
    first.mailbox === second.mailbox &&
    first.redirectUri === second.redirectUri &&
    first.scopes === second.scopes
  );
}

/**
 * Capture the dedicated reply mailbox configuration.
 *
 * Configuration binding is not proof of provider
 * authentication or current campaign authorization.
 *
 * The caller must independently verify the campaign,
 * recipient, message ownership and scheduler fence.
 *
 * No database access, provider access, decryption,
 * notification or transmission is performed.
 */
export function createSkipperCampaignReplyMailboxGuard(
  signal: AbortSignal
) {
  signal.throwIfAborted();

  if (!enabled()) return null;

  const adminUsername =
    (process.env.ADMIN_USERNAME ?? "").trim();

  if (!adminUsername) return null;

  const reject = (): never => {
    throw new Error(
      "CAMPAIGN_REPLY_MAILBOX_UNCONFIRMED"
    );
  };

  function capture() {
    try {
      return configuration();
    } catch {
      return reject();
    }
  }

  const initial = capture();

  // Preserve the existing incoming correspondence
  // mailbox identity derivation exactly.
  const mailboxKey = createHash("sha256")
    .update(initial.mailbox, "utf8")
    .digest("hex");

  const identity: CampaignReplyMailboxIdentity =
    Object.freeze({
      mailboxKey,
      agentId: initial.agentId,
      configurationBound: true,
      providerIdentityVerified: false,
      mailboxReadAuthorized: false,
      recipientVerified: false,
      queueClaimAuthorized: false,
      decryptionAuthorized: false,
      draftAuthorized: false,
      replyAuthorized: false,
      notificationAuthorized: false,
      transmissionAuthorized: false,
      ownershipReleaseAllowed: false,
      automaticRetryAllowed: false,
      commitConfirmed: false,
    });

  function assertCurrent(): void {
    signal.throwIfAborted();

    if (
      !enabled() ||
      (process.env.ADMIN_USERNAME ?? "").trim()
        !== adminUsername ||
      !sameConfiguration(initial, capture())
    ) reject();

    signal.throwIfAborted();
  }

  function assertIdentity(
    expectedMailboxKey: unknown,
    expectedAgentId: unknown
  ): void {
    assertCurrent();

    if (
      expectedMailboxKey !== identity.mailboxKey ||
      expectedAgentId !== identity.agentId
    ) reject();
  }

  assertCurrent();

  return Object.freeze({
    identity,
    assertCurrent,
    assertIdentity,
  });
}
