import "server-only";

import {
  getValidSkipperGoogleAccessToken
} from "@/lib/agent-plugins/google-token";

import type {
  RegistrationConnection
} from "@/lib/marketplace/registration";

import {
  listDueSkipperVerifications,
  claimSkipperVerification,
  loadOwnedSkipperVerification,
  finalizeSkipperVerification,
  reviewSkipperVerification,
} from "./skipper-verification-delivery-claims";

import {
  decryptSkipperVerificationCredential
} from "./skipper-verification-outbox";

import {
  matchesSkipperVerificationToken
} from "./skipper-email-verification";

function enabled(): boolean {
  return (
    process.env.SKIPPER_EMAIL_VERIFICATION_ENABLED === "true" &&
    process.env.SKIPPER_VERIFICATION_DELIVERY_ENABLED === "true"
  );
}

async function boundedJson(
  response: Response
): Promise<Record<string, unknown>> {
  if (!response.ok || !response.body) {
    throw new Error("Provider response unavailable.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();

  let raw = "";
  let size = 0;

  try {
    for (;;) {
      const { value, done } = await reader.read();

      if (done) break;

      size += value.length;

      if (size > 65536) {
        await reader.cancel();
        throw new Error("Provider response too large.");
      }

      raw += decoder.decode(value, { stream: true });
    }

    raw += decoder.decode();

    const result = JSON.parse(raw);

    if (
      !result ||
      typeof result !== "object" ||
      Array.isArray(result)
    ) {
      throw new Error("Invalid provider response.");
    }

    return result;

  } finally {
    reader.releaseLock();
  }
}

function buildVerificationMessage(
  recipientEmail: string,
  token: string
): string {
  if (
    recipientEmail.length > 254 ||
    !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,63}$/
      .test(recipientEmail) ||
    !/^[a-f0-9]{64}$/.test(token)
  ) {
    throw new Error("Invalid verification message.");
  }

  const link =
    "https://troothhurtz.app/skipper/verify-email#token=" +
    token;

  const body = [
    "Welcome to the TroothHurtz platform.",
    "",
    "You requested correspondence from SKIPPER.",
    "Please confirm your email address using this link:",
    "",
    link,
    "",
    "This verification link expires within 24 hours.",
    "Email confirmation does not approve your account.",
    "",
    "If you did not request this registration,",
    "you may disregard this message.",
    "",
    "SKIPPER",
    "TroothHurtz Platform"
  ].join("\r\n");

  return Buffer.from([
    "To: " + recipientEmail,
    "Subject: Confirm your TroothHurtz email address",
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(body, "utf8")
      .toString("base64")
      .match(/.{1,76}/g)?.join("\r\n") ?? ""
  ].join("\r\n"), "utf8").toString("base64url");
}

/**
 * Internal worker only.
 * No caller-supplied recipient, subject or message.
 * Database connection must use autocommit.
 */
export async function deliverSkipperVerification(
  db: RegistrationConnection,
  parentSignal?: AbortSignal
) {
  const summary = {
    discovered: 0,
    blocked: 0,
    sent: 0,
    review: 0
  };

  if (!enabled()) return summary;

  const deadline = AbortSignal.timeout(60000);

  const signal = parentSignal
    ? AbortSignal.any([parentSignal, deadline])
    : deadline;

  signal.throwIfAborted();

  const mailbox =
    process.env.SKIPPER_OUTREACH_MAILBOX
      ?.trim().toLowerCase();

  if (!mailbox || !process.env.SKIPPER_OUTREACH_AGENT_ID) {
    return summary;
  }

  const candidates =
    await listDueSkipperVerifications(db);

  summary.discovered = candidates.length;

  if (!candidates.length) return summary;

  const accessToken =
    await getValidSkipperGoogleAccessToken(signal);

  if (!accessToken) return summary;

  const headers = {
    Authorization: "Bearer " + accessToken,
    "Content-Type": "application/json"
  };

  const profile = await boundedJson(
    await fetch(
      "https://gmail.googleapis.com/gmail/v1/users/me/profile",
      {
        method: "GET",
        headers,
        redirect: "error",
        signal: AbortSignal.any([
          signal,
          AbortSignal.timeout(10000)
        ])
      }
    )
  );

  if (
    typeof profile.emailAddress !== "string" ||
    profile.emailAddress.trim().toLowerCase() !== mailbox
  ) {
    throw new Error("SKIPPER mailbox identity mismatch.");
  }

  for (const memberId of candidates) {
    signal.throwIfAborted();

    if (!enabled()) break;

    const claimId =
      await claimSkipperVerification(db, memberId);

    if (!claimId) {
      summary.blocked++;
      continue;
    }

    try {
      signal.throwIfAborted();

      const owned = await loadOwnedSkipperVerification(
        db, memberId, claimId
      );

      if (!owned) {
        throw new Error("Verification ownership unavailable.");
      }

      const token =
        decryptSkipperVerificationCredential(
          owned.encryptedToken,
          memberId,
          owned.recipientEmail
        );

      if (!matchesSkipperVerificationToken(
        token, owned.tokenHash
      )) {
        throw new Error("Verification credential mismatch.");
      }

      const raw = buildVerificationMessage(
        owned.recipientEmail,
        token
      );

      const current = await loadOwnedSkipperVerification(
        db, memberId, claimId
      );

      if (
        !current ||
        current.recipientEmail !== owned.recipientEmail ||
        current.tokenHash !== owned.tokenHash ||
        current.encryptedToken !== owned.encryptedToken ||
        !enabled()
      ) {
        throw new Error("Verification eligibility changed.");
      }

      signal.throwIfAborted();

      const result = await boundedJson(
        await fetch(
          "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
          {
            method: "POST",
            headers,
            body: JSON.stringify({ raw }),
            redirect: "error",
            signal: AbortSignal.any([
              signal,
              AbortSignal.timeout(20000)
            ])
          }
        )
      );

      const providerId = /^[A-Za-z0-9_-]{1,191}$/;

      if (
        typeof result.id !== "string" ||
        typeof result.threadId !== "string" ||
        !providerId.test(result.id) ||
        !providerId.test(result.threadId)
      ) {
        throw new Error("Provider acceptance unconfirmed.");
      }

      if (!(await finalizeSkipperVerification(
        db,
        memberId,
        claimId,
        result.id,
        result.threadId
      ))) {
        throw new Error("Delivery finalization failed.");
      }

      summary.sent++;
      break;

    } catch {
      // Never automatically retransmit an uncertain send.
      const reviewed = await reviewSkipperVerification(
        db, memberId, claimId
      );

      if (!reviewed) {
        throw new Error(
          "Verification delivery requires reconciliation."
        );
      }

      summary.review++;
      break;
    }
  }

  return summary;
}
