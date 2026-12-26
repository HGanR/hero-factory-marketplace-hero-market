-- SKIPPER campaign scope persistence.
-- Staged migration only.
-- Installation grants no authority.
-- No historical authorization or recipient backfill.
-- Requires explicit database migration approval.

CREATE TABLE IF NOT EXISTS
skipper_campaign_scopes (
  requestId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  requestFingerprint CHAR(64)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  fingerprintVersion SMALLINT NOT NULL DEFAULT 2,

  adminUserId BIGINT NOT NULL,

  audience VARCHAR(32)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  durationHours SMALLINT UNSIGNED NOT NULL,

  repliesEnabled TINYINT NOT NULL DEFAULT 0,

  notificationsEnabled TINYINT NOT NULL DEFAULT 0,

  createdAt DATETIME NOT NULL,

  PRIMARY KEY (requestId),

  CHECK (fingerprintVersion = 2),

  CHECK (
    adminUserId > 0
    AND adminUserId <= 2147483647
  ),

  CHECK (
    audience IN (
      'future_enrollments',
      'pending_accounts'
    )
  ),

  CHECK (durationHours BETWEEN 1 AND 720),

  CHECK (repliesEnabled IN (0, 1)),

  CHECK (notificationsEnabled IN (0, 1))
);

CREATE TABLE IF NOT EXISTS
skipper_campaign_authority_bindings (
  authorityGeneration CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  requestId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  boundAt DATETIME NOT NULL,

  PRIMARY KEY (authorityGeneration),

  KEY skipper_campaign_binding_request (
    requestId
  )
);

CREATE TABLE IF NOT EXISTS
skipper_campaign_recipients (
  requestId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  memberId BIGINT NOT NULL,

  recipientEmail VARCHAR(254) NOT NULL,

  selectedAt DATETIME NOT NULL,

  PRIMARY KEY (requestId, memberId),

  KEY skipper_campaign_recipient_member (
    memberId
  ),

  CHECK (memberId > 0)
);
