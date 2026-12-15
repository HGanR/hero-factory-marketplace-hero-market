import "server-only";

import {
  selectSkipperPromotionalAsset,
} from "./skipper-promotional-selection";


import {
  invokeSkipperCommercialAi,
  isSkipperCommercialProviderConfigured,
} from "./skipper-commercial-ai-provider";


import {
  loadSkipperCommercialConversationHistory,
} from "./skipper-commercial-conversation-history";


import {
  requestsSkipperCorrespondenceSuppression,
  suppressSkipperCorrespondence,
} from "./skipper-correspondence-suppression";


import {
  decryptSkipperCorrespondence,
} from "./skipper-correspondence-encryption";

import {
  loadClaimedSkipperIncomingReply,
} from "./skipper-incoming-reply-queue";

import {
  generateSkipperCommercialReplyDraft,
} from "./skipper-commercial-reply-draft";

import {
  normalizeCorrespondenceAddress,
} from "./skipper-correspondence-identity";

/**
 * Generate a draft exclusively from authorized, claimed correspondence.
 * No transmission or privileged tool execution.
 */
export async function draftClaimedSkipperIncomingReply(
  incomingId: string,
  claimId: string,
  parentSignal?: AbortSignal
) {
  parentSignal?.throwIfAborted();
  if (
    process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED !== "true" ||
    process.env.SKIPPER_LIVE_REPLY_DRAFT_ENABLED !== "true"
  ) return null;

  const record = await loadClaimedSkipperIncomingReply(
    incomingId, claimId
  );

  if (!record) return null;

  const decrypted = decryptSkipperCorrespondence(
    record.bodyEncrypted,
    record.id
  );

  const message = JSON.parse(decrypted) as {
    senderHeader?: unknown;
    subject?: unknown;
    bodyText?: unknown;
  };

  if (
    !message ||
    typeof message.senderHeader !== "string" ||
    typeof message.subject !== "string" ||
    typeof message.bodyText !== "string" ||
    !message.bodyText.trim()
  ) return null;

  if (
    normalizeCorrespondenceAddress(message.senderHeader) !==
    record.senderEmail
  ) return null;

  if (requestsSkipperCorrespondenceSuppression(
    message.subject + "\n" + message.bodyText
  )) {
    const suppressed = await suppressSkipperCorrespondence(
      record.memberId,
      record.senderEmail
    );

    if (!suppressed) {
      throw new Error("Correspondence suppression requires review.");
    }

    return null;
  }

  if (!isSkipperCommercialProviderConfigured()) {
    throw new Error("Commercial AI provider not authorized.");
  }

  const priorMessages =
    await loadSkipperCommercialConversationHistory(
      incomingId, claimId
    );

  parentSignal?.throwIfAborted();

  const draft = await generateSkipperCommercialReplyDraft({
    priorMessages,
    subject: message.subject,
    bodyText: message.bodyText,
  }, messages => invokeSkipperCommercialAi(messages, parentSignal));

  parentSignal?.throwIfAborted();

  const confirmed = await loadClaimedSkipperIncomingReply(
    incomingId, claimId
  );

  if (
    !confirmed ||
    confirmed.authorizedBy !== record.authorizedBy ||
    confirmed.memberId !== record.memberId ||
    confirmed.senderEmail !== record.senderEmail ||
    confirmed.gmailMessageId !== record.gmailMessageId ||
    confirmed.gmailThreadId !== record.gmailThreadId ||
    confirmed.bodyEncrypted !== record.bodyEncrypted
  ) return null;

  parentSignal?.throwIfAborted();

  return {
    incomingId,
    claimId,
    memberId: record.memberId,
    recipientEmail: record.senderEmail,
    authorizedBy: record.authorizedBy,
    gmailMessageId: record.gmailMessageId,
    gmailThreadId: record.gmailThreadId,
    originalSubject: message.subject,
    promotionalAssetId:
      selectSkipperPromotionalAsset(message.bodyText),
    bodyText: draft,
  };
}
