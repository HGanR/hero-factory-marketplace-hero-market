-- SKIPPER governed campaign incoming correspondence.
--
-- STAGED ONLY.
-- Validate in skipper_validation before release.
-- Do not execute against production.
-- Not automatically rerunnable.
--
-- Persistence does not authorize replies,
-- notifications, transmission or ownership release.
--
-- Message identity remains unique across campaigns
-- and authority generation changes.

CREATE TABLE skipper_campaign_incoming_correspondence (
  id CHAR(64)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  mailboxKey CHAR(64)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  agentId VARCHAR(191)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  campaignRequestId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  authorityGeneration CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  incomingRunId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  outboundReservationId CHAR(72)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  registrationAttemptId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  authorizedBy INT UNSIGNED NOT NULL,

  memberId BIGINT UNSIGNED NOT NULL,

  providerMessageId VARCHAR(191)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  providerThreadId VARCHAR(191)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  originalProviderMessageId VARCHAR(191)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  receivedAtMs BIGINT UNSIGNED NOT NULL,

  providerAcceptedAtMs BIGINT UNSIGNED NOT NULL,

  contentEncrypted MEDIUMTEXT NOT NULL,

  encryptionBindingVersion TINYINT UNSIGNED NOT NULL,

  contentVersion TINYINT UNSIGNED NOT NULL,

  senderAddressMatched TINYINT UNSIGNED NOT NULL,

  cryptographicAuthenticationVerified
    TINYINT UNSIGNED NOT NULL DEFAULT 0,

  untrustedContent TINYINT UNSIGNED NOT NULL DEFAULT 1,

  createdAt DATETIME(6) NOT NULL,

  PRIMARY KEY (id),

  UNIQUE KEY uq_skipper_campaign_incoming_mailbox_message (
    mailboxKey,
    providerMessageId
  ),

  UNIQUE KEY uq_skipper_campaign_incoming_agent_message (
    agentId,
    providerMessageId
  ),

  KEY idx_skipper_campaign_incoming_campaign (
    campaignRequestId,
    receivedAtMs
  ),

  KEY idx_skipper_campaign_incoming_thread (
    mailboxKey,
    providerThreadId,
    receivedAtMs
  ),

  KEY idx_skipper_campaign_incoming_member (
    memberId,
    receivedAtMs
  ),

  KEY idx_skipper_campaign_incoming_run (
    incomingRunId
  ),

  KEY idx_skipper_campaign_incoming_reservation (
    outboundReservationId
  ),

  CHECK (memberId > 0),

  CHECK (
    authorizedBy > 0
    AND authorizedBy <= 2147483647
  ),

  CHECK (
    campaignRequestId <> authorityGeneration
    AND campaignRequestId <> incomingRunId
    AND authorityGeneration <> incomingRunId
  ),

  CHECK (
    providerMessageId <> originalProviderMessageId
  ),

  CHECK (
    providerAcceptedAtMs > 0
    AND receivedAtMs > providerAcceptedAtMs
  ),

  CHECK (encryptionBindingVersion = 1),

  CHECK (contentVersion = 1),

  CHECK (senderAddressMatched = 1),

  CHECK (cryptographicAuthenticationVerified = 0),

  CHECK (untrustedContent = 1),

  CHECK (CHAR_LENGTH(contentEncrypted) > 0)
);
