-- SKIPPER campaign delivery recovery journal.
-- Additive staged migration only.
-- Requires explicit database migration approval.
-- No automatic installation or historical backfill.
-- Installation grants no transmission authority.
-- Journal insertion and queue correction must share
-- the same database transaction.
-- Never store credentials or correspondence content.

CREATE TABLE IF NOT EXISTS
skipper_campaign_recovery_journal (
  requestId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin
    NOT NULL,

  campaignRequestId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin
    NOT NULL,

  authorityGeneration CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin
    NOT NULL,

  registrationClaimId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin
    NOT NULL,

  reservationId CHAR(72)
    CHARACTER SET ascii COLLATE ascii_bin
    NOT NULL,

  memberId BIGINT NOT NULL,

  originalAdministratorId BIGINT NOT NULL,

  recoveryAdministratorId BIGINT NOT NULL,

  evidenceDigest CHAR(64)
    CHARACTER SET ascii COLLATE ascii_bin
    NOT NULL,

  evidenceProjectionVersion SMALLINT UNSIGNED
    NOT NULL DEFAULT 1,

  policyVersion SMALLINT UNSIGNED
    NOT NULL DEFAULT 1,

  previousQueueStatus ENUM(
    'review'
  ) NOT NULL,

  resultingQueueStatus ENUM(
    'sent'
  ) NOT NULL,

  decision ENUM(
    'campaign_registration_corrected'
  ) NOT NULL,

  reasonCode VARCHAR(80)
    CHARACTER SET ascii COLLATE ascii_bin
    NOT NULL,

  affectedRows INT UNSIGNED NOT NULL,

  createdAt DATETIME NOT NULL
    DEFAULT CURRENT_TIMESTAMP,

  PRIMARY KEY (requestId),

  UNIQUE KEY skipper_campaign_recovery_reservation (
    reservationId
  ),

  UNIQUE KEY skipper_campaign_recovery_claim (
    registrationClaimId
  ),

  KEY skipper_campaign_recovery_campaign (
    campaignRequestId,
    createdAt
  ),

  KEY skipper_campaign_recovery_member (
    memberId,
    createdAt
  ),

  KEY skipper_campaign_recovery_admin (
    recoveryAdministratorId,
    createdAt
  ),

  CHECK (memberId > 0),

  CHECK (
    originalAdministratorId > 0
    AND originalAdministratorId <= 2147483647
  ),

  CHECK (
    recoveryAdministratorId > 0
    AND recoveryAdministratorId <= 2147483647
  ),

  CHECK (
    campaignRequestId <> authorityGeneration
    AND campaignRequestId <> registrationClaimId
    AND authorityGeneration <> registrationClaimId
  ),

  CHECK (evidenceProjectionVersion = 1),

  CHECK (policyVersion = 1),

  CHECK (affectedRows = 1),

  CHECK (
    reasonCode =
      'CONFIRMED_CAMPAIGN_QUEUE_CORRECTED'
  )
);
