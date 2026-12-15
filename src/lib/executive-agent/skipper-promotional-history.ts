import "server-only";

import { sql } from "drizzle-orm";
import { withSkipperCommercialDb } from "./skipper-commercial-db";

import type {
  SkipperPromotionalAssetId,
} from "./skipper-promotional-assets";

export async function canSendSkipperPromotionalAsset(
  memberId: number,
  recipientEmail: string,
  assetId: SkipperPromotionalAssetId,
  sha256: string
): Promise<boolean> {
  if (
    !Number.isSafeInteger(memberId) ||
    memberId <= 0 ||
    !recipientEmail ||
    !/^[a-f0-9]{64}$/.test(sha256)
  ) return false;

  try {

    const [rows] = await withSkipperCommercialDb(db => db.execute(sql`
      SELECT id
      FROM email_notifications
      WHERE (
        userId = ${memberId}
        OR BINARY LOWER(TRIM(recipientEmail)) = ${recipientEmail}
      )
        AND emailType = 'SKIPPER_OUTREACH'
        AND status IN ('PENDING', 'SENT')
        AND CASE
          WHEN JSON_VALID(metadata) THEN (
            JSON_UNQUOTE(
              JSON_EXTRACT(metadata, '$.promotionalAssetId')
            ) = ${assetId}
            OR JSON_UNQUOTE(
              JSON_EXTRACT(metadata, '$.promotionalAttachmentSha256')
            ) = ${sha256}
          )
          ELSE status = 'PENDING'
        END
      LIMIT 1
    `));

    return Array.isArray(rows) && rows.length === 0;

  } catch {
    // Unavailable history must never authorize an attachment.
    return false;
  }
}
