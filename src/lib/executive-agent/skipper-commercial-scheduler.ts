import "server-only";

export function inspectSkipperCommercialScheduler() {
  const configuration = {
    scheduler:
      process.env.SKIPPER_COMMERCIAL_SCHEDULER_ENABLED === "true",
    httpExecution:
      process.env.SKIPPER_COMMERCIAL_HTTP_EXECUTION_ENABLED === "true",
    campaignExecution:
      process.env.SKIPPER_PENDING_CAMPAIGN_EXECUTION_ENABLED === "true",
    campaignProviderExecution:
      process.env.SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED === "true",
    campaignReplyStage:
      process.env.SKIPPER_CAMPAIGN_REPLY_STAGE_ENABLED === "true",
    campaignIncomingSuppression:
      process.env.SKIPPER_CAMPAIGN_INCOMING_SUPPRESSION_ENABLED === "true",
    campaignExecutiveNotifications:
      process.env.SKIPPER_CAMPAIGN_EXECUTIVE_NOTIFICATION_ENABLED === "true",
    automaticCorrespondence:
      process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED === "true",
    registrationQueue:
      process.env.SKIPPER_REGISTRATION_OUTREACH_QUEUE_ENABLED === "true",
    incomingSync:
      process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED === "true",
    outboundDelivery:
      process.env.SKIPPER_OUTREACH_SEND_ENABLED === "true",
    liveDraft:
      process.env.SKIPPER_LIVE_REPLY_DRAFT_ENABLED === "true",
    automaticReply:
      process.env.SKIPPER_AUTOMATIC_REPLY_SEND_ENABLED === "true",
    replyWorker:
      process.env.SKIPPER_AUTOMATIC_REPLY_WORKER_ENABLED === "true",
    commercialProvider:
      process.env.SKIPPER_COMMERCIAL_AI_ENABLED === "true",
    providerPrivacyReviewed:
      process.env.SKIPPER_COMMERCIAL_AI_PRIVACY_REVIEWED === "true",
    promotionalAttachments:
      process.env.SKIPPER_PROMOTIONAL_ATTACHMENTS_ENABLED === "true",
  };

  return {
    mode: "diagnostics_only" as const,
    configuration,
    executionAvailable: false,
    executionAvailabilityVerified: false,
    httpExecutionConfigured:
      configuration.scheduler &&
      configuration.httpExecution,
    readinessRequiresRuntimeVerification: true,
    processed: 0,
    sent: 0,
  };
}
