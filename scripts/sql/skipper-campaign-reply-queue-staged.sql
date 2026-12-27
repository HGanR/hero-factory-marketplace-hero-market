-- SKIPPER campaign-specific reply processing.
--
-- STAGED ONLY.
-- Validate in skipper_validation before release.
-- Do not execute against production.
-- Not automatically rerunnable.
--
-- Queue ownership does not grant drafting,
-- notification or transmission authority.
-- Uncertain transmission must never be
-- automatically reclaimed or retransmitted.

CREATE TABLE skipper_campaign_reply_queue (
  incomingId CHAR(64)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  campaignRequestId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  authorityGeneration CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  mailboxKey CHAR(64)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  agentId VARCHAR(191)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  memberId BIGINT UNSIGNED NOT NULL,

  authorizedBy INT UNSIGNED NOT NULL,

  providerMessageId VARCHAR(191)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  providerThreadId VARCHAR(191)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  status ENUM(
    'queued',
    'processing',
    'review',
    'sent',
    'suppressed',
    'expired'
  ) NOT NULL DEFAULT 'queued',

  claimId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NULL,

  executionRunId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NULL,

  claimedAt DATETIME(6) NULL,

  completedAt DATETIME(6) NULL,

  createdAt DATETIME(6) NOT NULL,

  updatedAt DATETIME(6) NOT NULL,

  PRIMARY KEY (incomingId),

  UNIQUE KEY uq_campaign_reply_message (
    mailboxKey,
    providerMessageId
  ),

  UNIQUE KEY uq_campaign_reply_agent_message (
    agentId,
    providerMessageId
  ),

  UNIQUE KEY uq_campaign_reply_claim (
    claimId
  ),

  KEY idx_campaign_reply_selection (
    campaignRequestId,
    authorityGeneration,
    status,
    createdAt
  ),

  KEY idx_campaign_reply_member (
    memberId,
    status
  ),

  CHECK (memberId > 0),

  CHECK (
    authorizedBy > 0
    AND authorizedBy <= 2147483647
  ),

  CHECK (
    campaignRequestId <> authorityGeneration
  ),

  CHECK (
    (
      claimId IS NULL
      AND executionRunId IS NULL
      AND claimedAt IS NULL
    )
    OR
    (
      claimId IS NOT NULL
      AND executionRunId IS NOT NULL
      AND claimedAt IS NOT NULL
    )
  ),

  CHECK (
    status <> 'queued'
    OR claimId IS NULL
  ),

  CHECK (
    status NOT IN ('processing', 'sent')
    OR claimId IS NOT NULL
  ),

  CHECK (
    (
      status IN ('queued', 'processing')
      AND completedAt IS NULL
    )
    OR
    (
      status IN (
        'review',
        'sent',
        'suppressed',
        'expired'
      )
      AND completedAt IS NOT NULL
    )
  ),

  CHECK (
    completedAt IS NULL
    OR completedAt >= createdAt
  ),

  CHECK (
    claimedAt IS NULL
    OR claimedAt >= createdAt
  ),

  CHECK (
    completedAt IS NULL
    OR claimedAt IS NULL
    OR completedAt >= claimedAt
  )
);
