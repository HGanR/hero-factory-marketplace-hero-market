import "server-only";

import { sql } from "drizzle-orm";
import { withSkipperCommercialDb } from "./skipper-commercial-db";

type ReconciliationCount = {
  total?: unknown;
};

function readCount(rows: unknown): number {
  if (!Array.isArray(rows) || rows.length !== 1) {
    throw new Error("Reconciliation count unavailable.");
  }

  const row = rows[0];

  if (!row || typeof row !== "object") {
    throw new Error("Invalid reconciliation count row.");
  }

  const raw = (row as ReconciliationCount).total;

  if (
    typeof raw !== "number" &&
    !(typeof raw === "string" && /^[0-9]+$/.test(raw))
  ) {
    throw new Error("Invalid reconciliation count type.");
  }

  const value = Number(raw);

  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error("Invalid reconciliation count.");
  }

  return value;
}

/**
 * Read-only recovery inspection.
 * Never releases ownership, modifies reservations,
 * retries transmissions or sends correspondence.
 */
export async function inspectSkipperCommercialReconciliation(
  signal?: AbortSignal
) {
  signal?.throwIfAborted();

  return withSkipperCommercialDb(async db => {
    const [owners] = await db.execute(sql`
      SELECT
        l.ownerId,
        l.acquiredAt,
        r.status,
        r.stage,
        r.outcomeCode
      FROM skipper_commercial_scheduler_lock l
      LEFT JOIN skipper_commercial_scheduler_runs r
        ON r.runId = l.ownerId
      WHERE l.lockId = 'skipper-commercial'
        AND l.ownerId IS NOT NULL
      LIMIT 2
    `);

    if (!Array.isArray(owners) || owners.length > 1) {
      throw new Error("Invalid scheduler ownership.");
    }

    signal?.throwIfAborted();

    const [registration] = await db.execute(sql`
      SELECT COUNT(*) AS total
      FROM skipper_registration_outreach_queue
      WHERE status IN ('processing', 'review')
    `);

    const [replies] = await db.execute(sql`
      SELECT COUNT(*) AS total
      FROM skipper_incoming_reply_queue
      WHERE status IN ('processing', 'review')
    `);

    const [reservations] = await db.execute(sql`
      SELECT COUNT(*) AS total
      FROM email_notifications
      WHERE emailType = 'SKIPPER_OUTREACH'
        AND status = 'PENDING'
    `);

    const [runs] = await db.execute(sql`
      SELECT COUNT(*) AS total
      FROM skipper_commercial_scheduler_runs
      WHERE status IN ('running', 'review')
    `);

    signal?.throwIfAborted();

    const unresolvedRegistration = readCount(registration);
    const unresolvedReplies = readCount(replies);
    const pendingReservations = readCount(reservations);
    const unresolvedRuns = readCount(runs);

    return {
      mode: "read_only" as const,
      schedulerOwnerPresent: owners.length === 1,
      unresolvedRegistration,
      unresolvedReplies,
      pendingReservations,
      unresolvedRuns,
      reconciliationRequired:
        owners.length > 0 ||
        unresolvedRegistration > 0 ||
        unresolvedReplies > 0 ||
        pendingReservations > 0 ||
        unresolvedRuns > 0,
      automaticRetryAllowed: false as const,
      ownershipReleased: false as const,
      messagesSent: 0,
    };
  }, signal);
}
