import "server-only";

import type { NextRequest } from "next/server";
import { sql } from "drizzle-orm";

import {
  verifyNpcAdminJwt,
} from "@/lib/admin/admin-session-jwt";

import type {
  withSkipperCommercialDb,
} from "./skipper-commercial-db";

type RecoveryDatabase = Parameters<
  Parameters<typeof withSkipperCommercialDb>[0]
>[0];

type RecoveryTransaction = Parameters<
  Parameters<RecoveryDatabase["transaction"]>[0]
>[0];

type TransactionAdministrator = {
  administratorId: number;
  username: string;
  expiresAt: number;
};

function configuredAdministrator(): string {
  return process.env.ADMIN_USERNAME
    ?.trim()
    .replace(/\\r?\\n/g, "") ?? "";
}

function validAdministratorId(
  value: unknown
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= 2147483647
  );
}

function parseAdministratorId(
  value: unknown
): number | null {
  if (validAdministratorId(value)) {
    return value;
  }

  if (
    typeof value !== "string" ||
    !/^[1-9][0-9]{0,9}$/.test(value)
  ) {
    return null;
  }

  const parsed = Number(value);

  return validAdministratorId(parsed) &&
    String(parsed) === value
    ? parsed
    : null;
}

function sessionCurrent(
  expiresAt: number
): boolean {
  return (
    Number.isSafeInteger(expiresAt) &&
    expiresAt > Math.floor(Date.now() / 1000)
  );
}

async function verifyTransactionSession(
  token: string,
  expectedAdministratorId: number,
  signal: AbortSignal
): Promise<TransactionAdministrator> {
  signal.throwIfAborted();

  const username = configuredAdministrator();

  if (!username || !token) {
    throw new Error(
      "RECOVERY_ADMIN_SESSION_REQUIRED"
    );
  }

  const payload = await verifyNpcAdminJwt(token);

  signal.throwIfAborted();

  if (!payload || payload.isAdmin !== true) {
    throw new Error(
      "RECOVERY_ADMIN_SESSION_INVALID"
    );
  }

  const claims = payload as Record<string, unknown>;

  const administratorId =
    parseAdministratorId(payload.userId);

  if (
    administratorId !== expectedAdministratorId ||
    payload.username !== username ||
    typeof claims.exp !== "number" ||
    !sessionCurrent(claims.exp)
  ) {
    throw new Error(
      "RECOVERY_ADMIN_SESSION_MISMATCH"
    );
  }

  return {
    administratorId,
    username,
    expiresAt: claims.exp,
  };
}

/**
 * Internal transaction-bound administrator revalidation.
 *
 * Requires prior request-origin validation and initial
 * administrator authentication.
 *
 * The transaction owner must keep the account lock
 * through the eventual recovery decision and journal write.
 *
 * This module does not establish historical authorization,
 * worker quiescence, provider settlement or mutation rights.
 *
 * Errors must propagate to the enclosing transaction.
 *
 * No independent database connection, commit, retry,
 * provider request or scheduler ownership release.
 */
export async function
revalidateSkipperRecoveryAdministratorInTransaction(
  transaction: RecoveryTransaction,
  request: NextRequest,
  expectedAdministratorId: number,
  signal?: AbortSignal
) {
  const cancellation = signal
    ? AbortSignal.any([request.signal, signal])
    : request.signal;

  cancellation.throwIfAborted();

  if (
    request.method !== "POST" ||
    !validAdministratorId(expectedAdministratorId)
  ) {
    throw new Error(
      "RECOVERY_ADMIN_TRANSACTION_INVALID"
    );
  }

  const token =
    request.cookies.get("admin-token")
      ?.value?.trim() ?? "";

  const session = await verifyTransactionSession(
    token,
    expectedAdministratorId,
    cancellation
  );

  cancellation.throwIfAborted();

  const [rows] = await transaction.execute(sql`
    SELECT
      id,
      username,
      isActive AS active,
      isApproved AS approved
    FROM marketplace_users
    WHERE id = ${session.administratorId}
    LIMIT 2
    FOR UPDATE
  `);

  cancellation.throwIfAborted();

  if (
    !Array.isArray(rows) ||
    rows.length !== 1 ||
    !rows[0] ||
    typeof rows[0] !== "object"
  ) {
    throw new Error(
      "RECOVERY_ADMIN_ACCOUNT_UNCONFIRMED"
    );
  }

  const account =
    rows[0] as Record<string, unknown>;

  if (
    account.id !== session.administratorId ||
    account.username !== session.username ||
    (account.active !== 1 &&
      account.active !== true) ||
    (account.approved !== 1 &&
      account.approved !== true)
  ) {
    throw new Error(
      "RECOVERY_ADMIN_ACCOUNT_NOT_AUTHORIZED"
    );
  }

  // The locking read may have waited for a competing
  // account update. Recheck the signed session afterward.

  const finalSession =
    await verifyTransactionSession(
      token,
      expectedAdministratorId,
      cancellation
    );

  if (
    finalSession.username !== session.username ||
    finalSession.expiresAt !== session.expiresAt ||
    configuredAdministrator() !== session.username ||
    !sessionCurrent(session.expiresAt)
  ) {
    throw new Error(
      "RECOVERY_ADMIN_SESSION_CHANGED"
    );
  }

  cancellation.throwIfAborted();

  return {
    administratorId: session.administratorId,
    sessionExpiresAt: session.expiresAt,
    authorizationVerified: true as const,
    accountLockedInTransaction: true as const,
    mutationAuthorized: false as const,
    historicalAuthorizationVerified: false as const,
    ownershipReleaseAllowed: false as const,
    transmissionAllowed: false as const,
    automaticRetryAllowed: false as const,
    commitConfirmed: false as const,
    finalSessionRevalidationRequired: true as const,
    messagesSent: 0 as const,
  };
}
