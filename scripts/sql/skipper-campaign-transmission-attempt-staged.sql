-- SKIPPER single-use campaign transmission attempt journal.
--
-- STAGED ONLY.
-- Validate in skipper_validation before release.
-- Do not execute against production.
-- Not automatically rerunnable.
--
-- One durable attempt per reservation and registration claim.
-- An existing attempt must never be reused to authorize
-- another provider request.
--
-- No automatic deletion, reset, expiration or retry.
-- Uncertain attempts require authorized reconciliation.

CREATE TABLE skipper_campaign_transmission_attempts (
  reservationId CHAR(72)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  attemptId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  campaignRunId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  campaignRequestId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  authorityGeneration CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  registrationClaimId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  approvalId VARCHAR(45)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  memberId BIGINT UNSIGNED NOT NULL,

  authorizedBy INT UNSIGNED NOT NULL,

  messageDigest CHAR(64)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  journalVersion TINYINT UNSIGNED NOT NULL,

  campaignMetadataVersion TINYINT UNSIGNED NOT NULL,

  status ENUM(
    'intent_recorded',
    'provider_accepted',
    'review'
  ) NOT NULL,

  recordedAt DATETIME(6) NOT NULL,

  providerAcceptedAt DATETIME(6) NULL,

  providerMessageId VARCHAR(191)
    CHARACTER SET ascii COLLATE ascii_bin NULL,

  providerThreadId VARCHAR(191)
    CHARACTER SET ascii COLLATE ascii_bin NULL,

  reviewedAt DATETIME(6) NULL,

  outcomeCode VARCHAR(80)
    CHARACTER SET ascii COLLATE ascii_bin NULL,

  PRIMARY KEY (reservationId),

  UNIQUE KEY uq_skipper_attempt_identity (
    attemptId
  ),

  UNIQUE KEY uq_skipper_attempt_claim (
    registrationClaimId
  ),

  INDEX idx_skipper_attempt_run_status (
    campaignRunId,
    status
  ),

  INDEX idx_skipper_attempt_status_time (
    status,
    recordedAt
  )
);
