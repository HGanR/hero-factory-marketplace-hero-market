import "server-only";

import { isIP } from "node:net";

import {
  consumeSkipperPublicRateLimit
} from "./skipper-public-rate-limit";

import type {
  RegistrationConnection
} from "./registration";

type GuardConnection = RegistrationConnection & {
  beginTransaction(): Promise<void>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
};

function trustedClientIdentity(
  request: Request
): string {
  // Do not trust arbitrary forwarded headers
  // outside the configured Vercel environment.
  if (process.env.VERCEL !== "1") {
    throw new Error("Trusted request environment unavailable.");
  }

  const identity = request.headers.get(
    "x-vercel-forwarded-for"
  )?.trim();

  if (!identity || !isIP(identity)) {
    throw new Error("Trusted client identity unavailable.");
  }

  return identity;
}

export async function enforceSkipperPublicRequestLimit(
  db: GuardConnection,
  request: Request,
  operation: "registration" | "verification"
) {
  if (
    operation !== "registration" &&
    operation !== "verification"
  ) {
    throw new Error("Invalid public operation.");
  }

  const identity = trustedClientIdentity(request);

  await db.beginTransaction();

  try {
    const local = await consumeSkipperPublicRateLimit(
      db, operation, identity
    );

    let result = local;

    if (
      local.allowed &&
      operation === "registration"
    ) {
      result = await consumeSkipperPublicRateLimit(
        db, "registrationGlobal", "global"
      );
    }

    // Persist allowed and denied attempts.
    await db.commit();

    return result;

  } catch (error) {
    await db.rollback().catch(() => {});
    throw error;
  }
}
