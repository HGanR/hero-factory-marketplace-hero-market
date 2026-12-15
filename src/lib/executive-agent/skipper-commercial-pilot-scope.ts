import "server-only";

import { sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import { withSkipperCommercialDb } from "./skipper-commercial-db";

export type SkipperCommercialPilotScope = {
  recipientEmail: string;
  authorizedAfter: number;
  checkpointKey: string;
};

export async function loadSkipperCommercialPilotScope(
  signal?: AbortSignal
): Promise<SkipperCommercialPilotScope> {
  signal?.throwIfAborted();

  const adminUsername =
    (process.env.ADMIN_USERNAME ?? "").trim();

  if (
    !adminUsername ||
    process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED !== "true"
  ) {
    throw new Error("Pilot synchronization unavailable.");
  }

  const [rows] = await withSkipperCommercialDb(
    db => db.execute(sql`
      SELECT
        a.pilotRecipient AS recipientEmail,
        UNIX_TIMESTAMP(a.authorizedAt) AS authorizedAfter,
        m.id AS memberId
      FROM skipper_automatic_correspondence_authorizations a
      INNER JOIN marketplace_users admin
        ON admin.id = a.authorizedBy
      INNER JOIN marketplace_users m
        ON BINARY LOWER(TRIM(m.email)) =
           BINARY a.pilotRecipient
      INNER JOIN skipper_correspondence_preferences p
        ON p.memberId = m.id
      WHERE a.workflow = 'incoming_reply'
        AND BINARY admin.username = ${adminUsername}
        AND admin.isActive = 1
        AND admin.isApproved = 1
        AND a.revokedAt IS NULL
        AND a.authorizedAt <= UTC_TIMESTAMP()
        AND a.expiresAt > UTC_TIMESTAMP()
        AND BINARY p.recipientEmail =
            BINARY a.pilotRecipient
        AND p.consentRecordedAt IS NOT NULL
        AND p.consentRecordedAt <= UTC_TIMESTAMP()
        AND p.suppressedAt IS NULL
      LIMIT 2
    `),
    signal
  );

  if (!Array.isArray(rows) || rows.length !== 1) {
    throw new Error("Unique pilot authorization unavailable.");
  }

  const row = rows[0] as {
    recipientEmail?: unknown;
    authorizedAfter?: unknown;
    memberId?: unknown;
  };

  const email = row.recipientEmail;
  const authorizedAfter = Number(row.authorizedAfter);
  const memberId = Number(row.memberId);

  if (
    typeof email !== "string" ||
    email.length > 254 ||
    email !== email.trim().toLowerCase() ||
    !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,63}$/.test(email) ||
    !Number.isSafeInteger(authorizedAfter) ||
    authorizedAfter <= 0 ||
    authorizedAfter > Math.floor(Date.now() / 1000) ||
    !Number.isSafeInteger(memberId) ||
    memberId <= 0
  ) {
    throw new Error("Invalid pilot synchronization scope.");
  }

  signal?.throwIfAborted();

  return {
    recipientEmail: email,
    authorizedAfter,
    checkpointKey: createHash("sha256")
      .update(JSON.stringify([
        "commercial-pilot-v1",
        memberId,
        email,
        authorizedAfter
      ]))
      .digest("hex"),
  };
}
