import "server-only";

import { createHmac } from "node:crypto";
import { isIP } from "node:net";

import type {
  RegistrationConnection
} from "@/lib/marketplace/registration";

const POLICIES = {
  verification: {
    limit: 20,
    seconds: 900,
    global: false
  },
  registration: {
    limit: 5,
    seconds: 3600,
    global: false
  },
  registrationGlobal: {
    limit: 100,
    seconds: 3600,
    global: true
  }
} as const;

export type SkipperRateLimitPolicy =
  keyof typeof POLICIES;

function rateLimitKey(
  policy: SkipperRateLimitPolicy,
  identity: string
): string {
  const secret =
    process.env.SKIPPER_PUBLIC_RATE_LIMIT_KEY;

  if (!secret || !/^[a-fA-F0-9]{64}$/.test(secret)) {
    throw new Error("Rate limit configuration unavailable.");
  }

  return createHmac(
    "sha256",
    Buffer.from(secret, "hex")
  )
    .update(JSON.stringify([
      "skipper-public-rate-limit-v1",
      policy,
      identity
    ]))
    .digest("hex");
}

/**
 * Requires a dedicated database transaction.
 * The caller must commit denied attempts as well.
 * Never include this operation in a registration
 * transaction that could roll back its counter.
 */
export async function consumeSkipperPublicRateLimit(
  db: RegistrationConnection,
  policy: SkipperRateLimitPolicy,
  identity: string
) {
  if (!Object.prototype.hasOwnProperty.call(
    POLICIES, policy
  )) {
    throw new Error("Invalid rate limit policy.");
  }

  const config = POLICIES[policy];

  if (config.global) {
    identity = "global";
  } else {
    if (
      typeof identity !== "string" ||
      !isIP(identity)
    ) {
      throw new Error("Trusted client identity unavailable.");
    }

    // Normalize IPv6 textual representations.
    identity = isIP(identity) === 6
      ? new URL("http://[" + identity + "]")
          .hostname.toLowerCase()
      : identity;
  }

  const key = rateLimitKey(policy, identity);

  const [clock] = await db.execute(
    `SELECT FLOOR(
       UNIX_TIMESTAMP() / ?
     ) * ? AS windowStart`,
    [config.seconds, config.seconds]
  );

  if (!Array.isArray(clock) || clock.length !== 1) {
    throw new Error("Rate limit clock unavailable.");
  }

  const windowStart = Number(clock[0].windowStart);

  if (
    !Number.isSafeInteger(windowStart) ||
    windowStart <= 0 ||
    windowStart % config.seconds !== 0
  ) {
    throw new Error("Invalid rate limit window.");
  }

  await db.execute(
    `INSERT INTO skipper_public_rate_limits
       (bucketKey, windowStart, requestCount, expiresAt)
     VALUES (
       ?, ?, 1,
       TIMESTAMPADD(
         SECOND, ?, UTC_TIMESTAMP()
       )
     )
     ON DUPLICATE KEY UPDATE
       requestCount = LEAST(requestCount + 1, ?)`,
    [
      key,
      windowStart,
      config.seconds * 2,
      config.limit + 1
    ]
  );

  const [rows] = await db.execute(
    `SELECT requestCount
     FROM skipper_public_rate_limits
     WHERE bucketKey = ?
       AND windowStart = ?
     FOR UPDATE`,
    [key, windowStart]
  );

  if (!Array.isArray(rows) || rows.length !== 1) {
    throw new Error("Rate limit state unavailable.");
  }

  const count = Number(rows[0].requestCount);

  if (
    !Number.isSafeInteger(count) ||
    count < 1 ||
    count > config.limit + 1
  ) {
    throw new Error("Invalid rate limit counter.");
  }

  return {
    allowed: count <= config.limit,
    limit: config.limit,
    remaining: Math.max(0, config.limit - count),
    retryAfter: config.seconds
  };
}

/**
 * Internal maintenance only.
 * Bounded cleanup of expired counters.
 */
export async function cleanupSkipperPublicRateLimits(
  db: RegistrationConnection
): Promise<number> {
  const [result] = await db.execute(
    `DELETE FROM skipper_public_rate_limits
     WHERE expiresAt <= UTC_TIMESTAMP()
     ORDER BY expiresAt
     LIMIT 1000`
  );

  const count = result?.affectedRows;

  if (
    !Number.isSafeInteger(count) ||
    count < 0 ||
    count > 1000
  ) {
    throw new Error("Rate limit cleanup unconfirmed.");
  }

  return count;
}
