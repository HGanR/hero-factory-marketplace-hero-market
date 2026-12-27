-- SKIPPER reply-only single-use transmission intent and acceptance.
-- STAGED ONLY. Validate in skipper_validation. Never replay existing stages.
-- No provider capability, automatic retry, deletion, or ownership release.
CREATE TABLE skipper_campaign_reply_attempts (
  incomingId CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  attemptId CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  claimId CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  executionRunId CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  campaignRequestId CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  authorityGeneration CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  authorizedBy INT UNSIGNED NOT NULL,
  memberId BIGINT UNSIGNED NOT NULL,
  mailboxKey CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  agentId VARCHAR(191) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  incomingProviderMessageId VARCHAR(191) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  originalProviderMessageId VARCHAR(191) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  providerThreadId VARCHAR(191) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  authorityFingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  recipientDigest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  incomingCiphertextDigest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  contentDigest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  messageDigest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  specialistDigest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  journalVersion TINYINT UNSIGNED NOT NULL,
  status ENUM('intent_recorded', 'provider_accepted', 'review') NOT NULL,
  recordedAt DATETIME(6) NOT NULL,
  providerAcceptedAt DATETIME(6) NULL,
  acceptedProviderMessageId VARCHAR(191) CHARACTER SET ascii COLLATE ascii_bin NULL,
  acceptedProviderThreadId VARCHAR(191) CHARACTER SET ascii COLLATE ascii_bin NULL,
  PRIMARY KEY (incomingId),
  UNIQUE KEY uq_campaign_reply_attempt_identity (attemptId),
  UNIQUE KEY uq_campaign_reply_attempt_claim (claimId),
  UNIQUE KEY uq_campaign_reply_attempt_provider (mailboxKey, incomingProviderMessageId),
  UNIQUE KEY uq_campaign_reply_attempt_accepted (mailboxKey, acceptedProviderMessageId),
  KEY idx_campaign_reply_attempt_status (status, recordedAt),
  KEY idx_campaign_reply_attempt_member (memberId, status),
  CHECK (authorizedBy > 0 AND authorizedBy <= 2147483647 AND memberId > 0),
  CHECK (journalVersion = 1),
  CHECK (attemptId <> claimId AND attemptId <> executionRunId
    AND attemptId <> campaignRequestId AND attemptId <> authorityGeneration),
  CHECK (incomingProviderMessageId <> originalProviderMessageId),
  CHECK (
    (status = 'provider_accepted'
      AND providerAcceptedAt IS NOT NULL AND providerAcceptedAt >= recordedAt
      AND acceptedProviderMessageId IS NOT NULL AND acceptedProviderThreadId IS NOT NULL
      AND acceptedProviderMessageId <> incomingProviderMessageId
      AND acceptedProviderMessageId <> originalProviderMessageId
      AND acceptedProviderThreadId = providerThreadId)
    OR
    (status IN ('intent_recorded', 'review') AND providerAcceptedAt IS NULL
      AND acceptedProviderMessageId IS NULL AND acceptedProviderThreadId IS NULL)
  )
);
