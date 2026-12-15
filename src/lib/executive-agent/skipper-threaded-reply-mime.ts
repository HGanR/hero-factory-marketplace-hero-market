import "server-only";

import { randomUUID } from "node:crypto";

import type {
  SkipperPromotionalAttachment,
} from "./skipper-promotional-assets";


import {
  normalizeCorrespondenceAddress,
} from "./skipper-correspondence-identity";

type ThreadedReplyInput = {
  recipientEmail: string;
  subject: string;
  bodyText: string;
  gmailThreadId: string;
  inReplyTo: string;
  references: string;
  attachment?: SkipperPromotionalAttachment;
};

export function buildSkipperThreadedReply(
  input: ThreadedReplyInput
) {
  const messageIdPattern =
    /^<[^<>\s\x00-\x1f\x7f]{1,250}>$/;

  if (
    normalizeCorrespondenceAddress(input.recipientEmail) !==
      input.recipientEmail ||
    input.recipientEmail.length > 254 ||
    !/^[a-zA-Z0-9_-]{1,191}$/.test(input.gmailThreadId) ||
    !messageIdPattern.test(input.inReplyTo) ||
    !input.subject.trim() ||
    input.subject.length > 200 ||
    /[\x00-\x1f\x7f]/.test(input.subject) ||
    !input.bodyText.trim() ||
    input.bodyText.length > 12000 ||
    input.bodyText.includes(String.fromCharCode(0))
  ) {
    throw new Error("Invalid threaded reply input.");
  }

  if (/[\x00-\x1f\x7f]/.test(input.references)) {
    throw new Error("Invalid reply references.");
  }

  const references = input.references.trim().split(/ +/);

  if (
    references.length > 16 ||
    references.some(value => !messageIdPattern.test(value)) ||
    references[references.length - 1] !== input.inReplyTo
  ) {
    throw new Error("Invalid reply reference chain.");
  }

  const subject = /^re:\s*/i.test(input.subject)
    ? input.subject
    : "Re: " + input.subject;

  // Fold encoded words without splitting Unicode characters.
  const subjectParts: string[] = [];
  let part = "";

  for (const character of subject) {
    if (Buffer.byteLength(part + character, "utf8") > 42) {
      subjectParts.push(part);
      part = "";
    }
    part += character;
  }

  if (part) subjectParts.push(part);

  const encodedSubject = subjectParts.map(value =>
    "=?UTF-8?B?" +
    Buffer.from(value, "utf8").toString("base64") +
    "?="
  ).join("\r\n ");

  const encodedBody = Buffer.from(
    input.bodyText, "utf8"
  ).toString("base64").match(/.{1,76}/g)?.join("\r\n") ?? "";

  const headers = [
    "To: " + input.recipientEmail,
    "Subject: " + encodedSubject,
    "In-Reply-To: " + input.inReplyTo,
    "References:\r\n " + references.join("\r\n "),
    "Auto-Submitted: auto-replied",
    "X-Auto-Response-Suppress: All",
    "MIME-Version: 1.0",
  ];

  const textPart = [
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    encodedBody,
  ];

  let mime: string;

  if (!input.attachment) {
    mime = [
      ...headers,
      ...textPart,
      "",
    ].join("\r\n");

  } else {
    const attachment = input.attachment;

    if (
      attachment.contentType !== "image/jpeg" ||
      !/^[a-zA-Z0-9_-]{1,80}\.jpg$/.test(
        attachment.filename
      ) ||
      !Buffer.isBuffer(attachment.bytes) ||
      attachment.bytes.length < 4 ||
      attachment.bytes.length > 2097152 ||
      attachment.bytes[0] !== 0xff ||
      attachment.bytes[1] !== 0xd8 ||
      attachment.bytes[2] !== 0xff ||
      attachment.bytes[attachment.bytes.length - 2] !== 0xff ||
      attachment.bytes[attachment.bytes.length - 1] !== 0xd9
    ) {
      throw new Error("Invalid promotional attachment.");
    }

    const boundary = "skipper-" + randomUUID();

    const encodedAttachment = attachment.bytes
      .toString("base64")
      .match(/.{1,76}/g)?.join("\r\n") ?? "";

    mime = [
      ...headers,
      'Content-Type: multipart/mixed; boundary="' +
        boundary + '"',
      "",
      "--" + boundary,
      ...textPart,
      "",
      "--" + boundary,
      'Content-Type: image/jpeg; name="' +
        attachment.filename + '"',
      'Content-Disposition: attachment; filename="' +
        attachment.filename + '"',
      "Content-Transfer-Encoding: base64",
      "",
      encodedAttachment,
      "",
      "--" + boundary + "--",
      "",
    ].join("\r\n");
  }

  return {
    threadId: input.gmailThreadId,
    raw: Buffer.from(mime, "utf8").toString("base64url"),
  };
}
