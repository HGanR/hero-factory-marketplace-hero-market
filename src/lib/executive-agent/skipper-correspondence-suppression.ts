import "server-only";

import { sql } from "drizzle-orm";
import { withSkipperCommercialDb } from "./skipper-commercial-db";
import {
  normalizeCorrespondenceAddress,
} from "./skipper-correspondence-identity";

/** Conservative screening of explicit opt-out requests.
 * Ambiguous requests require review rather than automatic delivery.
 */
export function requestsSkipperCorrespondenceSuppression(
  bodyText: string
): boolean {
  const text = bodyText
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

  return [
    /\bunsubscribe\b/,
    /\bopt[\s-]*out\b/,
    /\bstop\b.{0,40}\b(emailing|contacting|sending|messaging)\b/,
    /\bremove me\b.{0,50}\b(list|mailing|emails|communications)\b/,
    /\bdo not contact\b/,
    /\bdon['’]?t contact\b/,
    /\bno more emails\b/,
    /\bno further (emails|communications|contact)\b/,
    /^\s*stop[.!]?\s*$/,
  ].some(pattern => pattern.test(text));
}

/** Screen the independent subject and body as well as their combination.
 * A short standalone STOP must not be hidden by a nonempty subject. */
export function requestsSkipperCampaignReplySuppression(subject: string, body: string): boolean {
  return requestsSkipperCorrespondenceSuppression(subject) ||
    requestsSkipperCorrespondenceSuppression(body) ||
    requestsSkipperCorrespondenceSuppression(subject + "\n" + body);
}

export async function suppressSkipperCorrespondence(
  memberId: number,
  recipientEmail: string
): Promise<boolean> {
  if (
    !Number.isSafeInteger(memberId) ||
    memberId <= 0 ||
    normalizeCorrespondenceAddress(recipientEmail) !== recipientEmail
  ) return false;


  await withSkipperCommercialDb(db => db.execute(sql`
    UPDATE skipper_correspondence_preferences
    SET suppressedAt = COALESCE(
      suppressedAt, UTC_TIMESTAMP()
    )
    WHERE memberId = ${memberId}
      AND BINARY recipientEmail = ${recipientEmail}
  `));

  const [rows] = await withSkipperCommercialDb(db => db.execute(sql`
    SELECT memberId
    FROM skipper_correspondence_preferences
    WHERE memberId = ${memberId}
      AND BINARY recipientEmail = ${recipientEmail}
      AND suppressedAt IS NOT NULL
    LIMIT 1
  `));

  return Array.isArray(rows) && rows.length === 1;
}
