import "server-only";
import type {
  SkipperCommercialPilotScope,
} from "./skipper-commercial-pilot-scope";
import { readSkipperBoundedJson } from "./skipper-bounded-json";

import {
  SKIPPER_SYNC_PAGE_SIZE,
  SKIPPER_SYNC_READ_DEADLINE_MS,
} from "./skipper-correspondence-reservation";
import {
  getValidSkipperGoogleAccessToken,
} from "@/lib/agent-plugins/google-token";
import {
  getSkipperGoogleConfig,
} from "./skipper-google-config";

const GMAIL =
  "https://gmail.googleapis.com/gmail/v1/users/me";

const MAX_BODY_BYTES = 65536;

type GmailPart = {
  mimeType?: string;
  filename?: string;
  headers?: Array<{ name: string; value: string }>;
  body?: { data?: string; attachmentId?: string };
  parts?: GmailPart[];
};

type GmailMessage = {
  id: string;
  threadId: string;
  internalDate: string;
  labelIds?: string[];
  payload?: GmailPart;
};

export type SkipperIncomingMessage = {
  agentId: string;
  gmailMessageId: string;
  gmailThreadId: string;
  senderHeader: string;
  subject: string;
  bodyText: string;
  receivedAt: Date;
  classification: "UNCLASSIFIED";
};

async function readGoogle(
  token: string,
  url: URL,
  signal: AbortSignal
): Promise<unknown> {
  signal.throwIfAborted();
  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
    },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.any([
      signal,
      AbortSignal.timeout(20000),
    ]),
  });

  if (!response.ok) {
    throw new Error(
      `SKIPPER mailbox retrieval failed (${response.status}).`
    );
  }

  return readSkipperBoundedJson(
    response, 4 * 1024 * 1024, signal
  );
}

function header(
  payload: GmailPart | undefined,
  name: string
): string {
  return payload?.headers?.find(
    h => h.name.toLowerCase() === name.toLowerCase()
  )?.value ?? "";
}

function extractPlainText(
  part: GmailPart | undefined,
  depth = 0
): string {
  if (!part || depth > 12) return "";

  if (part.filename || part.body?.attachmentId) {
    return "";
  }

  if (
    part.mimeType === "text/plain" &&
    typeof part.body?.data === "string"
  ) {
    return Buffer.from(
      part.body.data.slice(0, MAX_BODY_BYTES * 2),
      "base64url"
    ).subarray(0, MAX_BODY_BYTES).toString("utf8");
  }

  if (part.mimeType?.startsWith("multipart/")) {
    let result = "";

    for (const child of (part.parts ?? []).slice(0, 50)) {
      result += extractPlainText(child, depth + 1);

      if (result.length >= MAX_BODY_BYTES) break;
      result += "\n";
    }

    return result.slice(0, MAX_BODY_BYTES).trim();
  }

  return "";
}

export async function readSkipperIncomingMail(
  pageToken?: string,
  signal: AbortSignal = AbortSignal.timeout(
    SKIPPER_SYNC_READ_DEADLINE_MS
  ),
  pilotScope?: SkipperCommercialPilotScope
): Promise<{
  messages: SkipperIncomingMessage[];
  nextPageToken: string | null;
}> {

  if (
    process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED !== "true"
  ) {
    throw new Error("SKIPPER correspondence synchronization disabled.");
  }

  const config = getSkipperGoogleConfig();

  signal.throwIfAborted();

  const token = await getValidSkipperGoogleAccessToken(
    signal
  );

  signal.throwIfAborted();

  if (!token) {
    throw new Error("SKIPPER verified mailbox unavailable.");
  }

  const listUrl = new URL(GMAIL + "/messages");

  listUrl.searchParams.set(
    "maxResults",
    String(SKIPPER_SYNC_PAGE_SIZE)
  );
  if (pilotScope) {
    if (
      typeof pilotScope.recipientEmail !== "string" ||
      pilotScope.recipientEmail.length > 254 ||
      !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,63}$/
        .test(pilotScope.recipientEmail) ||
      !Number.isSafeInteger(pilotScope.authorizedAfter) ||
      pilotScope.authorizedAfter <= 0
    ) {
      throw new Error("Invalid pilot mailbox scope.");
    }

    listUrl.searchParams.set(
      "q",
      "in:inbox from:" + pilotScope.recipientEmail +
      " after:" + Math.max(0, pilotScope.authorizedAfter - 1)
    );
  } else {
    listUrl.searchParams.set("q", "in:inbox");
  }

  if (pageToken) {
    listUrl.searchParams.set("pageToken", pageToken);
  }

  const listing = await readGoogle(token, listUrl, signal) as {
    messages?: Array<{ id: string }>;
    nextPageToken?: string;
  };

  const messages: SkipperIncomingMessage[] = [];

  for (const item of (listing.messages ?? []).slice(0, SKIPPER_SYNC_PAGE_SIZE)) {
    if (
      typeof item.id !== "string" ||
      !/^[A-Za-z0-9_-]{1,191}$/.test(item.id)
    ) continue;

    const messageUrl = new URL(
      GMAIL + "/messages/" + encodeURIComponent(item.id)
    );

    messageUrl.searchParams.set("format", "full");

    const message = await readGoogle(
      token, messageUrl, signal
    ) as GmailMessage;

    if (
      message.id !== item.id ||
      !/^[A-Za-z0-9_-]{1,191}$/.test(message.threadId ?? "") ||
      message.labelIds?.includes("SENT") ||
      message.labelIds?.includes("DRAFT")
    ) continue;

    const receivedAt = new Date(Number(message.internalDate));

    if (!Number.isFinite(receivedAt.getTime())) continue;

    if (pilotScope) {
      const fromHeaders = (message.payload?.headers ?? [])
        .filter(h => h.name.toLowerCase() === "from");

      if (fromHeaders.length !== 1) continue;

      const raw = fromHeaders[0].value.trim();
      const bracketed = raw.match(/^[^<>]*<([^<>]+)>$/);

      const sender = (bracketed ? bracketed[1] : raw)
        .trim().toLowerCase();

      if (
        sender !== pilotScope.recipientEmail ||
        receivedAt.getTime() <
          pilotScope.authorizedAfter * 1000 ||
        message.labelIds?.includes("SPAM") ||
        message.labelIds?.includes("TRASH")
      ) continue;
    }

    messages.push({
      agentId: config.agentId,
      gmailMessageId: message.id,
      gmailThreadId: message.threadId,
      senderHeader: header(message.payload, "From").slice(0, 998),
      subject: header(message.payload, "Subject").slice(0, 998),
      bodyText: extractPlainText(message.payload),
      receivedAt,
      classification: "UNCLASSIFIED",
    });
  }

  signal.throwIfAborted();

  return {
    messages,
    nextPageToken: listing.nextPageToken ?? null,
  };
}
