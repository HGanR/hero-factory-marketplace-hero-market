import "server-only";

import { sql } from "drizzle-orm";

import {
  snapshotSkipperPendingRecipients
} from "./skipper-campaign-recipient-snapshot";

type CampaignTransaction =
  Parameters<typeof snapshotSkipperPendingRecipients>[0];

type SnapshotReceipt =
  Awaited<ReturnType<typeof snapshotSkipperPendingRecipients>>;

/**
 * Prepare queue records inside the same governance transaction.
 *
 * Queue preparation is not delivery authorization.
 * Existing queue records are never reset or replaced.
 * Campaign execution remains separately interlocked.
 */
export async function prepareSkipperCampaignQueue(
  tx: CampaignTransaction,
  requestId: string,
  authorityGeneration: string,
  signal?: AbortSignal
) {
  signal?.throwIfAborted();

  const snapshot: SnapshotReceipt =
    await snapshotSkipperPendingRecipients(
      tx,
      requestId,
      authorityGeneration,
      signal
    );

  signal?.throwIfAborted();

  if (
    snapshot.requestId !== requestId ||
    snapshot.authorityGeneration !== authorityGeneration ||
    !Number.isSafeInteger(snapshot.recipientCount) ||
    snapshot.recipientCount < 0
  ) {
    throw new Error("INVALID_CAMPAIGN_SNAPSHOT_RECEIPT");
  }

  if (snapshot.recipientCount === 0) {
    return Object.freeze({
      requestId,
      authorityGeneration,
      recipientCount: 0,
      preparedCount: 0
    });
  }

  // Insert missing queue entries only.
  // Duplicate keys must fail rather than reset existing state.
  const inserted = await tx.execute(sql`
    INSERT INTO skipper_registration_outreach_queue (
      memberId,
      dueAt,
      status,
      campaignRequestId
    )
    SELECT
      r.memberId,
      UTC_TIMESTAMP(),
      'queued',
      r.requestId
    FROM skipper_campaign_recipients r
    INNER JOIN marketplace_users m
      ON m.id = r.memberId
    LEFT JOIN skipper_registration_outreach_queue q
      ON q.memberId = r.memberId
    WHERE r.requestId = ${requestId}
      AND m.isApproved = 0
      AND BINARY m.email = BINARY r.recipientEmail
      AND q.memberId IS NULL
  `);

  signal?.throwIfAborted();

  const insertedCount = Array.isArray(inserted)
    ? inserted[0]?.affectedRows
    : undefined;

  if (
    typeof insertedCount !== "number" ||
    !Number.isSafeInteger(insertedCount) ||
    insertedCount < 0 ||
    insertedCount > snapshot.recipientCount
  ) {
    throw new Error("CAMPAIGN_QUEUE_INSERT_UNCONFIRMED");
  }

  // Bind existing untouched queue rows to this campaign.
  // Never overwrite another campaign's ownership.
  const assigned = await tx.execute(sql`
    UPDATE skipper_registration_outreach_queue q
    INNER JOIN skipper_campaign_recipients r
      ON r.memberId = q.memberId
    INNER JOIN marketplace_users m
      ON m.id = q.memberId
    SET q.campaignRequestId = r.requestId
    WHERE r.requestId = ${requestId}
      AND m.isApproved = 0
      AND BINARY m.email = BINARY r.recipientEmail
      AND q.status = 'queued'
      AND q.claimId IS NULL
      AND q.reservationId IS NULL
      AND q.authorityGeneration IS NULL
      AND q.campaignRequestId IS NULL
  `);

  signal?.throwIfAborted();

  const assignedCount = Array.isArray(assigned)
    ? assigned[0]?.affectedRows
    : undefined;

  if (
    typeof assignedCount !== "number" ||
    !Number.isSafeInteger(assignedCount) ||
    assignedCount < 0 ||
    insertedCount + assignedCount !== snapshot.recipientCount
  ) {
    throw new Error("CAMPAIGN_QUEUE_ASSIGNMENT_MISMATCH");
  }

  // Verify every snapshot recipient has an untouched queue row.
  // Any concurrent claim or eligibility change denies completion.
  const verified = await tx.execute(sql`
    SELECT COUNT(*) AS preparedCount
    FROM skipper_campaign_recipients r
    INNER JOIN marketplace_users m
      ON m.id = r.memberId
    INNER JOIN skipper_registration_outreach_queue q
      ON q.memberId = r.memberId
    WHERE r.requestId = ${requestId}
      AND m.isApproved = 0
      AND BINARY m.email = BINARY r.recipientEmail
      AND q.status = 'queued'
      AND q.claimId IS NULL
      AND q.reservationId IS NULL
      AND q.authorityGeneration IS NULL
      AND q.campaignRequestId = r.requestId
  `);

  signal?.throwIfAborted();

  if (
    !Array.isArray(verified) ||
    !Array.isArray(verified[0]) ||
    verified[0].length !== 1
  ) {
    throw new Error("CAMPAIGN_QUEUE_READBACK_UNAVAILABLE");
  }

  const rawCount = verified[0][0]?.preparedCount;

  const preparedCount =
    typeof rawCount === "number"
      ? rawCount
      : typeof rawCount === "string" &&
          /^(0|[1-9][0-9]*)$/.test(rawCount)
        ? Number(rawCount)
        : NaN;

  if (
    !Number.isSafeInteger(preparedCount) ||
    preparedCount !== snapshot.recipientCount
  ) {
    throw new Error("CAMPAIGN_QUEUE_COUNT_MISMATCH");
  }

  return Object.freeze({
    requestId,
    authorityGeneration,
    recipientCount: snapshot.recipientCount,
    preparedCount
  });
}
