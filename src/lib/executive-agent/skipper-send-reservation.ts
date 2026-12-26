import "server-only";
import { createHash } from "node:crypto";
import type { MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "@/lib/db/schema";
import {
  isSkipperCampaignTransmissionAuthority,
  type SkipperCampaignTransmissionAuthority,
} from "./skipper-campaign-transmission-authority";

/** Insert-only reservation. Never delete or automatically retry an uncertain send.
 * Initial outreach is unique per member; identical follow-ups are unique per member.
 * The caller must verify approval, recipient and mailbox before calling.
 */
export async function reserveSkipperSend(
  db: Pick<
    MySql2Database<typeof schema>,
    "insert"
  >,
  input: { approvalId: string; memberId: number; recipientEmail: string; subject: string; bodyText: string; purpose: string;
    promotionalAttachment?: {
      assetId: string;
      filename: string;
      sha256: string;
    };
    automaticRegistration?: {
      claimId: string;
      authorizedBy: number;
    };
    campaignAuthority?: SkipperCampaignTransmissionAuthority;
    automaticReply?: {
      incomingId: string;
      authorizedBy: number;
      gmailThreadId: string;
    };
  },
): Promise<string> {
  const reply = input.automaticReply;
  const registration = input.automaticRegistration;

  const campaignInput = input.campaignAuthority;

  if (
    campaignInput !== undefined &&
    !isSkipperCampaignTransmissionAuthority(campaignInput)
  ) {
    throw new Error("Invalid campaign reservation authority.");
  }

  const campaign = campaignInput === undefined
    ? undefined
    : Object.freeze({
        campaignRequestId: campaignInput.campaignRequestId,
        authorityGeneration: campaignInput.authorityGeneration,
        registrationClaimId: campaignInput.registrationClaimId,
        adminUserId: campaignInput.adminUserId,
        approvalId: campaignInput.approvalId,
        memberId: campaignInput.memberId,
        recipientEmail: campaignInput.recipientEmail,
      });

  if (campaign !== undefined && (
    !isSkipperCampaignTransmissionAuthority(campaign) ||
    !registration ||
    reply !== undefined ||
    input.promotionalAttachment !== undefined ||
    input.purpose !== "initial_outreach" ||
    campaign.memberId !== input.memberId ||
    campaign.recipientEmail !== input.recipientEmail ||
    campaign.approvalId !== input.approvalId ||
    campaign.registrationClaimId !== registration.claimId ||
    campaign.adminUserId !== registration.authorizedBy
  )) {
    throw new Error("Campaign reservation ownership mismatch.");
  }

  if (registration && (
    reply ||
    input.purpose !== "initial_outreach" ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
      .test(registration.claimId) ||
    !Number.isSafeInteger(registration.authorizedBy) ||
    registration.authorizedBy <= 0 ||
    input.approvalId !== "standing-" + registration.claimId
  )) {
    throw new Error("Invalid registration reservation.");
  }

  const promo = input.promotionalAttachment;

  if (promo && (
    !reply ||
    !["introduction", "trust_education", "smart_trust", "trust_vault"]
      .includes(promo.assetId) ||
    !/^[a-zA-Z0-9_-]{1,80}\.jpg$/.test(promo.filename) ||
    !/^[a-f0-9]{64}$/.test(promo.sha256)
  )) {
    throw new Error("Invalid promotional reservation.");
  }


  if (reply && (
    input.purpose !== "follow_up" ||
    !/^[a-f0-9]{64}$/.test(reply.incomingId) ||
    !Number.isSafeInteger(reply.authorizedBy) ||
    reply.authorizedBy <= 0 ||
    !/^[a-zA-Z0-9_-]{1,191}$/.test(reply.gmailThreadId)
  )) {
    throw new Error("Invalid automatic reply reservation.");
  }

  const key = reply
    ? ["incoming_reply", reply.incomingId]
    : input.purpose === "initial_outreach"
      ? [input.memberId, "initial"]
      : [input.memberId, "followup", input.subject, input.bodyText];

  const id = "skipper-" + createHash("sha256").update(JSON.stringify(key)).digest("hex");
  // A duplicate primary key or any database failure must abort transmission.
  await db.insert(schema.emailNotifications).values({
    id,
    userId: input.memberId,
    recipientEmail: input.recipientEmail,
    subject: input.subject,
    body: input.bodyText,
    emailType: "SKIPPER_OUTREACH",
    status: "PENDING",
    metadata: JSON.stringify({
      approvalId: input.approvalId,
      purpose: input.purpose,
      ...(registration ? {
        authorizationMode: campaign
          ? "campaign_registration"
          : "standing_registration",
        registrationClaimId: registration.claimId,
        authorizedBy: registration.authorizedBy,
        ...(campaign ? {
          campaignRequestId: campaign.campaignRequestId,
          authorityGeneration: campaign.authorityGeneration,
          campaignMetadataVersion: 1,
        } : {}),
      } : {}),
      ...(reply ? {
        authorizationMode: "standing_incoming_reply",
        authorizedBy: reply.authorizedBy,
        incomingId: reply.incomingId,
        gmailThreadId: reply.gmailThreadId,
      } : {}),
      ...(promo ? {
        promotionalAssetId: promo.assetId,
        promotionalAttachmentFilename: promo.filename,
        promotionalAttachmentSha256: promo.sha256,
      } : {}),
      reconciliationRequired: true,
    }),
  });
  return id;
}
