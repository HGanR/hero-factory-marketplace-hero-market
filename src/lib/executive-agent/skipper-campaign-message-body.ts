import "server-only";

const MAX_BODY_BYTES = 32768;
const MAX_PARTS = 64;
const MAX_DEPTH = 8;

export type CampaignMessageBody = Readonly<{
  bodyText: string;
  byteLength: number;
  contentType: "text/plain";
  untrustedContent: true;
  attachmentsProcessed: false;
  htmlProcessed: false;
  replyAuthorized: false;
  notificationAuthorized: false;
  transmissionAuthorized: false;
}>;

function record(
  value: unknown
): Record<string, unknown> | null {
  return value &&
    typeof value === "object" &&
    !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
}

/**
 * Pure extraction of bounded inline plain text.
 *
 * This function does not establish message identity,
 * authorize mailbox access or execute message content.
 */
export function extractSkipperCampaignMessageBody(
  input: unknown
): CampaignMessageBody | null {
  let visited = 0;
  let invalid = false;

  const bodies: string[] = [];

  function visit(value: unknown, depth: number): void {
    if (invalid) return;

    if (++visited > MAX_PARTS || depth > MAX_DEPTH) {
      invalid = true;
      return;
    }

    const part = record(value);

    if (
      !part ||
      typeof part.mimeType !== "string" ||
      typeof part.filename !== "string"
    ) {
      invalid = true;
      return;
    }

    const body = record(part.body);

    if (!body) {
      invalid = true;
      return;
    }

    // Never process attachments or external body references.
    if (
      part.filename !== "" ||
      body.attachmentId !== undefined
    ) return;

    if (part.mimeType === "text/plain") {
      if (
        part.parts !== undefined ||
        typeof body.data !== "string" ||
        typeof body.size !== "number" ||
        !Number.isSafeInteger(body.size) ||
        body.size <= 0 ||
        body.size > MAX_BODY_BYTES ||
        body.data.length >
          Math.ceil(MAX_BODY_BYTES * 4 / 3) ||
        !/^[A-Za-z0-9_-]+$/.test(body.data)
      ) {
        invalid = true;
        return;
      }

      const decoded = Buffer.from(body.data, "base64url");

      if (
        decoded.length !== body.size ||
        decoded.toString("base64url") !== body.data
      ) {
        invalid = true;
        return;
      }

      try {
        const text = new TextDecoder("utf-8", {
          fatal: true,
        }).decode(decoded);

        if (
          !text.trim() ||
          /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)
        ) {
          invalid = true;
          return;
        }

        bodies.push(text);
      } catch {
        invalid = true;
      }

      return;
    }

    if (
      part.mimeType === "multipart/alternative" ||
      part.mimeType === "multipart/mixed" ||
      part.mimeType === "multipart/related"
    ) {
      if (
        !Array.isArray(part.parts) ||
        part.parts.length === 0 ||
        part.parts.length > MAX_PARTS ||
        body.data !== undefined
      ) {
        invalid = true;
        return;
      }

      for (const child of part.parts) {
        visit(child, depth + 1);
      }
    }

    // HTML, embedded messages and other MIME types
    // are deliberately not processed.
  }

  visit(input, 0);

  // Reject ambiguous messages containing multiple
  // eligible plain-text bodies.
  if (invalid || bodies.length !== 1) return null;

  return Object.freeze({
    bodyText: bodies[0],
    byteLength: Buffer.byteLength(bodies[0], "utf8"),
    contentType: "text/plain" as const,
    untrustedContent: true as const,
    attachmentsProcessed: false as const,
    htmlProcessed: false as const,
    replyAuthorized: false as const,
    notificationAuthorized: false as const,
    transmissionAuthorized: false as const,
  });
}
