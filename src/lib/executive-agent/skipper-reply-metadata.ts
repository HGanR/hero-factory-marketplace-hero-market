import "server-only";
import {
  getValidSkipperGoogleAccessToken,
} from "@/lib/agent-plugins/google-token";

import {
  normalizeCorrespondenceAddress,
} from "./skipper-correspondence-identity";

type GmailHeader = {
  name: string;
  value: string;
};

type GmailMessageMetadata = {
  id?: string;
  threadId?: string;
  labelIds?: string[];
  payload?: {
    headers?: GmailHeader[];
  };
};

export function verifySkipperReplyMetadata(
  message: GmailMessageMetadata,
  expected: {
    gmailMessageId: string;
    gmailThreadId: string;
    recipientEmail: string;
  }
) {
  if (
    message.id !== expected.gmailMessageId ||
    message.threadId !== expected.gmailThreadId
  ) return null;

  const labels = message.labelIds ?? [];

  if (labels.some(label =>
    ["SENT", "DRAFT", "SPAM", "TRASH"].includes(label)
  )) return null;

  const headers = message.payload?.headers;

  if (!Array.isArray(headers)) return null;

  const values = (name: string) =>
    headers.filter(
      header => header.name.toLowerCase() === name.toLowerCase()
    ).map(header => header.value);

  const from = values("From");
  const replyTo = values("Reply-To");
  const messageIds = values("Message-ID");
  const subjects = values("Subject");
  const autoSubmitted = values("Auto-Submitted");
  const precedence = values("Precedence");

  if (
    from.length !== 1 ||
    normalizeCorrespondenceAddress(from[0]) !==
      expected.recipientEmail ||
    replyTo.length > 1 ||
    (replyTo.length === 1 &&
      normalizeCorrespondenceAddress(replyTo[0]) !==
        expected.recipientEmail)
  ) return null;

  if (
    autoSubmitted.some(value =>
      value.trim().toLowerCase() !== "no"
    ) ||
    precedence.some(value =>
      /^(bulk|list|junk)$/i.test(value.trim())
    ) ||
    values("List-Id").length ||
    values("List-Unsubscribe").length ||
    values("X-Autoreply").length ||
    values("X-Autorespond").length ||
    values("X-Auto-Response-Suppress").length ||
    values("Return-Path").some(value => value.trim() === "<>")
  ) return null;

  if (
    messageIds.length !== 1 ||
    !/^<[^<>\s\x00-\x1f\x7f]{1,250}>$/.test(messageIds[0]) ||
    subjects.length !== 1 ||
    !subjects[0].trim() ||
    subjects[0].length > 998 ||
    /[\x00-\x1f\x7f]/.test(subjects[0])
  ) return null;

  const references = values("References");

  if (references.length > 1) return null;

  const previous = references.length
    ? references[0].trim().split(/\s+/)
    : [];

  if (previous.some(value =>
    !/^<[^<>\s\x00-\x1f\x7f]{1,250}>$/.test(value)
  )) return null;

  const chain = [...new Set([
    ...previous.slice(-15),
    messageIds[0],
  ])];

  return {
    gmailThreadId: expected.gmailThreadId,
    inReplyTo: messageIds[0],
    references: chain.join(" "),
    subject: subjects[0],
  };
}


/** Read-only metadata retrieval through SKIPPER's dedicated mailbox. */
export async function fetchVerifiedSkipperReplyMetadata(
  expected: {
    gmailMessageId: string;
    gmailThreadId: string;
    recipientEmail: string;
  },
  parentSignal?: AbortSignal
) {
  if (
    process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED !== "true" ||
    process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED !== "true" ||
    !/^[a-zA-Z0-9_-]{1,191}$/.test(expected.gmailMessageId) ||
    !/^[a-zA-Z0-9_-]{1,191}$/.test(expected.gmailThreadId) ||
    normalizeCorrespondenceAddress(expected.recipientEmail) !==
      expected.recipientEmail
  ) return null;

  const deadline = AbortSignal.timeout(25000);

  const signal = parentSignal
    ? AbortSignal.any([deadline, parentSignal])
    : deadline;

  try {
    signal.throwIfAborted();

    const token = await getValidSkipperGoogleAccessToken(signal);

    if (!token) return null;

    signal.throwIfAborted();

    const url = new URL(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/" +
      encodeURIComponent(expected.gmailMessageId)
    );

    url.searchParams.set("format", "metadata");

    for (const header of [
      "From",
      "Reply-To",
      "Message-ID",
      "Subject",
      "References",
      "In-Reply-To",
      "Auto-Submitted",
      "Precedence",
      "List-Id",
      "List-Unsubscribe",
      "X-Autoreply",
      "X-Autorespond",
      "X-Auto-Response-Suppress",
      "Return-Path",
    ]) {
      url.searchParams.append("metadataHeaders", header);
    }

    const response = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/json",
      },
      cache: "no-store",
      redirect: "error",
      signal,
    });

    if (!response.ok || !response.body) return null;

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;

    try {
      while (true) {
        signal.throwIfAborted();

        const { done, value } = await reader.read();

        if (done) break;

        size += value.byteLength;

        if (size > 131072) {
          await reader.cancel();
          return null;
        }

        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }

    signal.throwIfAborted();

    const message = JSON.parse(
      Buffer.concat(chunks).toString("utf8")
    ) as GmailMessageMetadata;

    return verifySkipperReplyMetadata(message, expected);

  } catch {
    // Never expose provider credentials or raw correspondence.
    return null;
  }
}


/** Confirm that the intended reply target remains the latest
 * message in the Gmail conversation.
 */
export async function verifySkipperLatestThreadMessage(
  expected: {
    gmailMessageId: string;
    gmailThreadId: string;
  },
  parentSignal?: AbortSignal
): Promise<boolean> {
  if (
    process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED !== "true" ||
    process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED !== "true" ||
    !/^[a-zA-Z0-9_-]{1,191}$/.test(expected.gmailMessageId) ||
    !/^[a-zA-Z0-9_-]{1,191}$/.test(expected.gmailThreadId)
  ) return false;

  const deadline = AbortSignal.timeout(25000);

  const signal = parentSignal
    ? AbortSignal.any([deadline, parentSignal])
    : deadline;

  try {
    signal.throwIfAborted();

    const token =
      await getValidSkipperGoogleAccessToken(signal);

    if (!token) return false;

    const url = new URL(
      "https://gmail.googleapis.com/gmail/v1/users/me/threads/" +
      encodeURIComponent(expected.gmailThreadId)
    );

    url.searchParams.set("format", "metadata");

    url.searchParams.set(
      "fields",
      "id,messages(id,threadId,internalDate,labelIds)"
    );

    const response = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/json",
      },
      cache: "no-store",
      redirect: "error",
      signal,
    });

    if (!response.ok || !response.body) return false;

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;

    try {
      while (true) {
        signal.throwIfAborted();

        const { done, value } = await reader.read();

        if (done) break;

        size += value.byteLength;

        if (size > 262144) {
          await reader.cancel();
          return false;
        }

        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }

    signal.throwIfAborted();

    return isSkipperLatestThreadMessage(
      JSON.parse(Buffer.concat(chunks).toString("utf8")),
      expected
    );

  } catch {
    return false;
  }
}

export function isSkipperLatestThreadMessage(
  thread: unknown,
  expected: {
    gmailMessageId: string;
    gmailThreadId: string;
  }
): boolean {
  if (!thread || typeof thread !== "object") return false;

  const value = thread as {
    id?: unknown;
    messages?: unknown;
  };

  if (
    value.id !== expected.gmailThreadId ||
    !Array.isArray(value.messages) ||
    value.messages.length === 0 ||
    value.messages.length > 1000
  ) return false;

  const messages: {
    id: string;
    timestamp: number;
    labels: string[];
  }[] = [];

  const seen = new Set<string>();

  for (const message of value.messages) {
    if (!message || typeof message !== "object") return false;

    if (
      typeof message.id !== "string" ||
      seen.has(message.id) ||
      message.threadId !== expected.gmailThreadId ||
      typeof message.internalDate !== "string" ||
      !/^\d{1,16}$/.test(message.internalDate) ||
      !Array.isArray(message.labelIds) ||
      !message.labelIds.every(
        (label: unknown) => typeof label === "string"
      )
    ) return false;

    const timestamp = Number(message.internalDate);

    if (
      !Number.isSafeInteger(timestamp) ||
      timestamp <= 0
    ) return false;

    seen.add(message.id);

    messages.push({
      id: message.id,
      timestamp,
      labels: message.labelIds,
    });
  }

  const target = messages.find(
    message => message.id === expected.gmailMessageId
  );

  if (!target) return false;

  if (target.labels.some(label =>
    ["SENT", "DRAFT", "SPAM", "TRASH"].includes(label)
  )) return false;

  // Reject newer messages and ambiguous timestamp ties.
  return !messages.some(message =>
    message.id !== target.id &&
    message.timestamp >= target.timestamp
  );
}
