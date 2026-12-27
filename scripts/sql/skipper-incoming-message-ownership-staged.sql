-- SKIPPER shared incoming message ownership registry.
--
-- STAGED ONLY.
-- Validate in skipper_validation before release.
-- Do not execute against production.
-- Not automatically rerunnable.
--
-- Ownership is independent of campaign duration,
-- authority generation and scheduler execution.
--
-- Both legacy and campaign persistence must acquire
-- ownership within their respective write transactions.
--
-- Ownership alone does not authorize replies,
-- notifications or transmission.

CREATE TABLE skipper_incoming_message_ownership (
  mailboxKey CHAR(64)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  providerMessageId VARCHAR(191)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  agentId VARCHAR(191)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  providerThreadId VARCHAR(191)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  ownerKind VARCHAR(16)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  ownerRecordId CHAR(64)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  campaignRequestId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NULL,

  ownershipVersion TINYINT UNSIGNED NOT NULL,

  acquiredAt DATETIME(6) NOT NULL,

  PRIMARY KEY (
    mailboxKey,
    providerMessageId
  ),

  UNIQUE KEY uq_skipper_message_owner_agent_message (
    agentId,
    providerMessageId
  ),

  UNIQUE KEY uq_skipper_message_owner_record (
    ownerKind,
    ownerRecordId
  ),

  KEY idx_skipper_message_owner_thread (
    mailboxKey,
    providerThreadId
  ),

  KEY idx_skipper_message_owner_campaign (
    campaignRequestId
  ),

  CHECK (
    ownerKind IN ('legacy', 'campaign')
  ),

  CHECK (
    (
      ownerKind = 'legacy'
      AND campaignRequestId IS NULL
    )
    OR
    (
      ownerKind = 'campaign'
      AND campaignRequestId IS NOT NULL
    )
  ),

  CHECK (ownershipVersion = 1),

  CHECK (CHAR_LENGTH(providerMessageId) > 0),

  CHECK (CHAR_LENGTH(providerThreadId) > 0),

  CHECK (CHAR_LENGTH(agentId) > 0)
);
