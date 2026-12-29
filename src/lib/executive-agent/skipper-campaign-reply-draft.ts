import "server-only";
import { createHash } from "node:crypto";
import { consultSkipperCampaignSpecialist, revalidateSkipperCampaignSpecialistAdvice } from "./skipper-campaign-specialist-consultation";
import { recoverSkipperCampaignReplyContent } from "./skipper-campaign-reply-content-recovery";
import { generateSkipperCommercialReplyDraft } from "./skipper-commercial-reply-draft";
import { invokeSkipperCommercialAi, isSkipperCommercialProviderConfigured } from "./skipper-commercial-ai-provider";
import { requestsSkipperCampaignReplySuppression } from "./skipper-correspondence-suppression";
import { createSkipperCampaignReplyMailboxGuard } from "./skipper-campaign-reply-mailbox";

type Claim = Parameters<typeof recoverSkipperCampaignReplyContent>[0];
const generated = new WeakSet<object>();

/** In-process evidence only: a frozen caller-authored object or serialized
 * receipt cannot impersonate an actual generated draft. No send authority. */
export function isSkipperGeneratedCampaignReplyDraft(value: unknown): value is CampaignGeneratedReplyDraft {
  return !!value && typeof value === "object" && generated.has(value);
}
export type CampaignGeneratedReplyDraft = Extract<Awaited<ReturnType<typeof draftSkipperCampaignReply>>, {status:"drafted"}>;

function enabled() {
  return process.env.SKIPPER_CAMPAIGN_REPLY_DRAFT_ENABLED === "true" &&
    process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED === "true" &&
    process.env.SKIPPER_LIVE_REPLY_DRAFT_ENABLED === "true" &&
    isSkipperCommercialProviderConfigured();
}

function reject(): never { throw new Error("CAMPAIGN_REPLY_DRAFT_UNCONFIRMED"); }

/**
 * Draft only. Restricted specialist advisory inference where authorized; no
 * privileged tools, general agent delegation, email delivery or
 * persistence. Suppression requests must be resolved by the campaign
 * lifecycle before further processing. Do not automatically retry.
 */
export async function draftSkipperCampaignReply(claim: Claim, parentSignal?: AbortSignal) {
  parentSignal?.throwIfAborted();
  if (!enabled() || !claim || !Object.isFrozen(claim) || claim.commitConfirmed !== true) return reject();
  const admin = (process.env.ADMIN_USERNAME ?? "").trim();
  if (!admin) return reject();
  const providerKey = process.env.SKIPPER_COMMERCIAL_AI_API_KEY;
  const sharedProviderKey = process.env.OPENAI_API_KEY;
  const sharedProviderMode = process.env.SKIPPER_COMMERCIAL_AI_USE_EXISTING_OPENAI_KEY;
  const providerEnvironment = process.env.VERCEL_ENV;
  const providerModel = process.env.SKIPPER_COMMERCIAL_AI_MODEL;
  const deadline = AbortSignal.timeout(60000);
  const signal = parentSignal ? AbortSignal.any([parentSignal,deadline]) : deadline;
  const guard = createSkipperCampaignReplyMailboxGuard(signal);
  if (!guard) return reject();
  function current() {
    signal.throwIfAborted();
    if (!enabled() || (process.env.ADMIN_USERNAME ?? "").trim() !== admin ||
        process.env.SKIPPER_COMMERCIAL_AI_API_KEY !== providerKey ||
        process.env.OPENAI_API_KEY !== sharedProviderKey ||
        process.env.SKIPPER_COMMERCIAL_AI_USE_EXISTING_OPENAI_KEY !== sharedProviderMode ||
        process.env.VERCEL_ENV !== providerEnvironment ||
        process.env.SKIPPER_COMMERCIAL_AI_MODEL !== providerModel) return reject();
    guard!.assertIdentity(claim.mailboxKey,claim.agentId);
  }
  current();
  const recovered = await recoverSkipperCampaignReplyContent(claim,signal);
  current();
  const message = recovered.content;
  if (!Object.isFrozen(recovered) || !Object.isFrozen(message) ||
      recovered.claimId !== claim.claimId || recovered.executionRunId !== claim.executionRunId ||
      recovered.commitConfirmed !== true || recovered.draftAuthorized !== false ||
      typeof recovered.specialistConsultationRequired !== "boolean" ||
      !/^[a-f0-9]{64}$/.test(recovered.authorityFingerprint) ||
      recovered.transmissionAuthorized !== false || message.id !== claim.incomingId ||
      message.authenticatedDecryptionConfirmed !== true || message.untrustedContent !== true) return reject();
  const restricted = Object.freeze({replyAuthorized:false as const,transmissionAuthorized:false as const,
    notificationAuthorized:false as const,delegationAuthorized:false as const,automaticRetryAllowed:false as const});
  if (requestsSkipperCampaignReplySuppression(message.subject,message.bodyText)) {
    return Object.freeze({status:"suppression_required" as const,claimId:claim.claimId,
      incomingId:claim.incomingId,...restricted});
  }
  current();
  const advice = recovered.specialistConsultationRequired
    ? await consultSkipperCampaignSpecialist(claim,signal) : undefined;
  current();
  if (advice && (advice.evidence.authorityFingerprint !== recovered.authorityFingerprint ||
      advice.evidence.contentDigest !== createHash("sha256").update(JSON.stringify([message.subject,message.bodyText]),"utf8").digest("hex"))) return reject();
  const bodyText = await generateSkipperCommercialReplyDraft({
    subject:message.subject,bodyText:message.bodyText,
    ...(advice ? {specialistAdvisory:advice.advisory} : {}),
  }, messages => {
    current();
    return invokeSkipperCommercialAi(messages,signal);
  });
  current();
  if (advice) await revalidateSkipperCampaignSpecialistAdvice(claim,advice,signal);
  current();
  const confirmed = await recoverSkipperCampaignReplyContent(claim,signal);
  current();
  if (confirmed.commitConfirmed !== true || confirmed.claimId !== recovered.claimId ||
      confirmed.executionRunId !== recovered.executionRunId ||
      confirmed.specialistConsultationRequired !== recovered.specialistConsultationRequired ||
      confirmed.authorityFingerprint !== recovered.authorityFingerprint ||
      !Object.isFrozen(confirmed.content) ||
      Reflect.ownKeys(confirmed.content).length !== Reflect.ownKeys(message).length ||
      !Object.entries(message).every(([key,value]) =>
        Object.getOwnPropertyDescriptor(confirmed.content,key)?.value === value)) return reject();
  if (typeof bodyText !== "string" || !bodyText.trim() || bodyText.length > 12000 ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(bodyText)) return reject();
  const receipt = Object.freeze({status:"drafted" as const,claimId:claim.claimId,incomingId:claim.incomingId,
    executionRunId:claim.executionRunId,memberId:claim.memberId,recipientEmail:message.senderEmail,
    providerThreadId:message.providerThreadId,providerMessageId:message.providerMessageId,
    internetMessageId:message.internetMessageId,originalSubject:message.subject,bodyText,
    persistedAuthorityRevalidated:true as const,authorityFingerprint:recovered.authorityFingerprint,
    contentDigest:createHash("sha256").update(JSON.stringify([message.subject,message.bodyText]),"utf8").digest("hex"),
    ...(advice ? {specialistEvidence:advice.evidence} : {}),...restricted});
  generated.add(receipt);
  return receipt;
}
