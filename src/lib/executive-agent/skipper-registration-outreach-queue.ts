import type { RegistrationConnection } from "@/lib/marketplace/registration";

/** Called inside the registration transaction only when the queue migration is installed.
 * Queueing is not permission to send. A separate worker must enforce consent,
 * suppression, member existence, deduplication and authorized delivery.
 */
export async function enqueueSkipperRegistrationOutreach(db: RegistrationConnection, memberId: number) {
  if (!Number.isSafeInteger(memberId) || memberId <= 0) throw new Error("Invalid member ID");
  await db.execute(
    "INSERT INTO skipper_registration_outreach_queue (memberId, dueAt, status) VALUES (?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 5 MINUTE), 'queued') ON DUPLICATE KEY UPDATE memberId = memberId",
    [memberId],
  );
}
