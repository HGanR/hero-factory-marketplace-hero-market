import {
  randomBytes,
  createHash,
  timingSafeEqual,
} from "node:crypto";

export const SKIPPER_VERIFICATION_TTL_MS =
  24 * 60 * 60 * 1000;

export function hashSkipperVerificationToken(
  token: string
): string {
  if (!/^[a-f0-9]{64}$/.test(token)) {
    throw new Error("Invalid verification token.");
  }

  return createHash("sha256")
    .update(token, "utf8")
    .digest("hex");
}

export function createSkipperVerificationToken(
  now = Date.now()
) {
  if (!Number.isSafeInteger(now) || now <= 0 ||
      !Number.isSafeInteger(now + SKIPPER_VERIFICATION_TTL_MS)) {
    throw new Error("Invalid verification timestamp.");
  }

  const token = randomBytes(32).toString("hex");

  return {
    token,
    tokenHash: hashSkipperVerificationToken(token),
    expiresAt: new Date(
      now + SKIPPER_VERIFICATION_TTL_MS
    ),
  };
}

export function matchesSkipperVerificationToken(
  token: string,
  storedHash: string
): boolean {
  if (
    typeof token !== "string" ||
    typeof storedHash !== "string" ||
    !/^[a-f0-9]{64}$/.test(token) ||
    !/^[a-f0-9]{64}$/.test(storedHash)
  ) {
    return false;
  }

  return timingSafeEqual(
    Buffer.from(
      hashSkipperVerificationToken(token),
      "hex"
    ),
    Buffer.from(storedHash, "hex")
  );
}
