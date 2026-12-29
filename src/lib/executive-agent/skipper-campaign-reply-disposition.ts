import "server-only";
import { sql } from "drizzle-orm";
import { withLockedSkipperCampaignReplyContent, type CampaignReplyCommittedClaim } from "./skipper-campaign-reply-locked-content";
import { requestsSkipperCampaignReplySuppression } from "./skipper-correspondence-suppression";
import { parseSkipperDatabaseInteger } from "./skipper-database-integer";

type Claim = CampaignReplyCommittedClaim;
type Status = "draft_pending" | "suppressed" | "review";
const enabled = () => process.env.SKIPPER_CAMPAIGN_REPLY_DISPOSITION_ENABLED === "true";
function reject(): never { throw new Error("CAMPAIGN_REPLY_DISPOSITION_UNCONFIRMED"); }

function own(row: unknown,key: string): unknown {
  if (!row || typeof row !== "object" || Array.isArray(row)) return reject();
  const descriptor = Object.getOwnPropertyDescriptor(row,key);
  if (!descriptor || !("value" in descriptor)) return reject();
  return descriptor.value;
}
function single(rows: unknown): unknown {
  if (!Array.isArray(rows) || rows.length !== 1) return reject();
  return rows[0];
}
function oneMutation(result: unknown): void {
  if (own(result,"affectedRows") !== 1) reject();
}
function receipt(claim: Claim,status: Status) {
  return Object.freeze({status,claimId:claim.claimId,incomingId:claim.incomingId,
    executionRunId:claim.executionRunId,campaignRequestId:claim.campaignRequestId,
    authorityGeneration:claim.authorityGeneration,memberId:claim.memberId,
    suppressionPersisted:status === "suppressed",queueCompleted:status !== "draft_pending",
    draftAuthorized:false as const,replyAuthorized:false as const,transmissionAuthorized:false as const,
    notificationAuthorized:false as const,delegationAuthorized:false as const,
    ownershipReleaseAllowed:false as const,automaticRetryAllowed:false as const});
}

/** Pre-provider disposition only. Always re-read the actual claimed message;
 * a caller cannot choose a recipient or force suppression. Both the exact
 * preference update and queue completion commit together. A review retains
 * its claim and blocks other replies; no retry/requeue or ownership release.
 * A future reply-attempt journal must be integrated before using a terminal
 * disposition after provider dispatch. This module has no provider capability.
 */
async function disposition(claim: Claim, mode: "screen" | "review", signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (!enabled()) return reject();
  const result = await withLockedSkipperCampaignReplyContent(claim,async (tx,verified,assertClaimCurrent)=>{
    function current() {
      assertClaimCurrent();
      if (!enabled()) reject();
    }
    current();
    const {content,expiresAt} = verified;
    if (typeof content.subject !== "string" || typeof content.bodyText !== "string") return reject();
    const optedOut = requestsSkipperCampaignReplySuppression(content.subject,content.bodyText);
    if (!optedOut && mode === "screen") return receipt(claim,"draft_pending");
    const status = optedOut ? "suppressed" as const : "review" as const;
    const email = content.senderEmail;
    current();
    if (optedOut) {
      // The locked recipient lookup already matched this exact member,
      // snapshot address, recorded registration consent and unsuppressed preference.
      // Never insert, replace, or clear preferences or consent.
      const [changed] = await tx.execute(sql`
        UPDATE skipper_correspondence_preferences
        SET suppressedAt = COALESCE(suppressedAt, UTC_TIMESTAMP(6))
        WHERE memberId = ${claim.memberId}
          AND BINARY recipientEmail = BINARY ${email}
          AND suppressedAt IS NULL AND consentRecordedAt IS NOT NULL
          AND consentRecordedAt <= UTC_TIMESTAMP(6)
          AND UTC_TIMESTAMP(6) < FROM_UNIXTIME(${expiresAt})
      `);
      current();
      oneMutation(changed);
      const [preferences] = await tx.execute(sql`
        SELECT memberId, recipientEmail,
          CASE WHEN suppressedAt IS NOT NULL AND suppressedAt <= UTC_TIMESTAMP(6)
            THEN 1 ELSE 0 END AS suppressionVerified
        FROM skipper_correspondence_preferences
        WHERE memberId = ${claim.memberId}
          AND BINARY recipientEmail = BINARY ${email}
        LIMIT 2 FOR UPDATE
      `);
      current();
      const preference = single(preferences);
      if (parseSkipperDatabaseInteger(own(preference,"memberId")) !== claim.memberId ||
          own(preference,"recipientEmail") !== email ||
          parseSkipperDatabaseInteger(own(preference,"suppressionVerified")) !== 1) return reject();
    }

    // No state reset, claim overwrite, ownership release or text storage.
    // Exact identity and a still-current processing claim are required.
    const [changed] = await tx.execute(sql`
      UPDATE skipper_campaign_reply_queue q
      SET q.status = ${status}, q.completedAt = UTC_TIMESTAMP(6), q.updatedAt = UTC_TIMESTAMP(6)
      WHERE BINARY q.incomingId = BINARY ${claim.incomingId}
        AND BINARY q.claimId = BINARY ${claim.claimId}
        AND BINARY q.executionRunId = BINARY ${claim.executionRunId}
        AND BINARY q.campaignRequestId = BINARY ${claim.campaignRequestId}
        AND BINARY q.authorityGeneration = BINARY ${claim.authorityGeneration}
        AND BINARY q.mailboxKey = BINARY ${claim.mailboxKey}
        AND BINARY q.agentId = BINARY ${claim.agentId}
        AND BINARY q.providerMessageId = BINARY ${claim.providerMessageId}
        AND BINARY q.providerThreadId = BINARY ${claim.providerThreadId}
        AND q.memberId = ${claim.memberId} AND q.authorizedBy = ${claim.authorizedBy}
        AND q.status = 'processing' AND q.completedAt IS NULL
        AND q.claimedAt IS NOT NULL AND q.claimedAt <= UTC_TIMESTAMP(6)
        AND q.createdAt <= q.claimedAt
        AND UTC_TIMESTAMP(6) < FROM_UNIXTIME(${expiresAt})
        AND EXISTS (
          SELECT 1 FROM skipper_correspondence_preferences p
          WHERE p.memberId = q.memberId AND BINARY p.recipientEmail = BINARY ${email}
            AND p.consentRecordedAt IS NOT NULL AND p.consentRecordedAt <= UTC_TIMESTAMP(6)
            AND (
              (${status} = 'suppressed' AND p.suppressedAt IS NOT NULL AND p.suppressedAt <= UTC_TIMESTAMP(6))
              OR (${status} = 'review' AND p.suppressedAt IS NULL)
            )
        )
    `);
    current();
    oneMutation(changed);
    const [rows] = await tx.execute(sql`
      SELECT incomingId, claimId, executionRunId, campaignRequestId, authorityGeneration,
        mailboxKey, agentId, providerMessageId, providerThreadId, memberId, authorizedBy, status,
        CASE WHEN completedAt IS NOT NULL AND claimedAt IS NOT NULL
          AND completedAt >= claimedAt AND claimedAt >= createdAt
          AND completedAt <= UTC_TIMESTAMP(6) AND updatedAt = completedAt
          THEN 1 ELSE 0 END AS completionVerified
      FROM skipper_campaign_reply_queue
      WHERE BINARY incomingId = BINARY ${claim.incomingId}
      LIMIT 2 FOR UPDATE
    `);
    current();
    const row = single(rows);
    for (const key of ["incomingId","claimId","executionRunId","campaignRequestId","authorityGeneration",
      "mailboxKey","agentId","providerMessageId","providerThreadId"] as const) {
      if (own(row,key) !== claim[key]) return reject();
    }
    if (parseSkipperDatabaseInteger(own(row,"memberId")) !== claim.memberId ||
        parseSkipperDatabaseInteger(own(row,"authorizedBy")) !== claim.authorizedBy ||
        own(row,"status") !== status || parseSkipperDatabaseInteger(own(row,"completionVerified")) !== 1) return reject();
    current();
    return receipt(claim,status);
  },signal);
  signal?.throwIfAborted();
  if (!enabled()) return reject();
  return Object.freeze({...result,commitConfirmed:true as const});
}

/** Screen before AI or provider preparation, independently of AI configuration. */
export function screenSkipperCampaignReplyClaim(claim: Claim, signal?: AbortSignal) {
  return disposition(claim,"screen",signal);
}

/** Finalize a non-transmitted claim for human review; opt-out takes precedence. */
export function markSkipperCampaignReplyForReview(claim: Claim, signal?: AbortSignal) {
  return disposition(claim,"review",signal);
}
