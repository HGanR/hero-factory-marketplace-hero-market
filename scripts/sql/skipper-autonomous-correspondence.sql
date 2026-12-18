-- Explicit migration.
-- Installation does not grant authorization.
-- No historical accounts are backfilled.

CREATE TABLE IF NOT EXISTS
skipper_autonomous_correspondence_authorizations (
  workflow VARCHAR(32) NOT NULL,
  authorizedBy BIGINT NOT NULL,
  authorityGeneration CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  authorizedAt DATETIME NOT NULL,
  expiresAt DATETIME NOT NULL,
  suspendedAt DATETIME NULL,
  revokedAt DATETIME NULL,
  PRIMARY KEY (workflow),
  UNIQUE KEY skipper_authority_generation (
    authorityGeneration
  ),
  CHECK (
    workflow IN (
      'registration_outreach',
      'incoming_reply'
    )
  ),
  CHECK (expiresAt > authorizedAt)
);

CREATE TABLE IF NOT EXISTS
skipper_autonomous_correspondence_enrollments (
  memberId BIGINT NOT NULL,
  recipientEmail VARCHAR(254) NOT NULL,
  enrolledAt DATETIME NOT NULL,
  consentRecordedAt DATETIME NOT NULL,
  consentVersion VARCHAR(64) NOT NULL,
  revokedAt DATETIME NULL,
  PRIMARY KEY (memberId),
  KEY skipper_autonomous_recipient (recipientEmail),
  KEY skipper_autonomous_enrollment (enrolledAt)
);


-- Verification credentials are stored as hashes only.
CREATE TABLE IF NOT EXISTS skipper_email_verifications (
  memberId BIGINT NOT NULL,
  recipientEmail VARCHAR(254) NOT NULL,
  tokenHash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  consentVersion VARCHAR(64) NOT NULL,
  createdAt DATETIME NOT NULL,
  expiresAt DATETIME NOT NULL,
  consumedAt DATETIME NULL,
  revokedAt DATETIME NULL,
  PRIMARY KEY (memberId),
  UNIQUE KEY skipper_verification_token (tokenHash),
  KEY skipper_verification_expiry (expiresAt),
  CHECK (expiresAt > createdAt)
);


-- Durable verification delivery.
-- No plaintext verification credentials are stored.
CREATE TABLE IF NOT EXISTS skipper_verification_outbox (
  memberId BIGINT NOT NULL,
  recipientEmail VARCHAR(254) NOT NULL,
  encryptedToken VARCHAR(512) NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'queued',
  claimId CHAR(36) NULL,
  createdAt DATETIME NOT NULL,
  expiresAt DATETIME NOT NULL,
  claimedAt DATETIME NULL,
  sentAt DATETIME NULL,
  gmailMessageId VARCHAR(191) NULL,
  gmailThreadId VARCHAR(191) NULL,
  PRIMARY KEY (memberId),
  KEY skipper_verification_due (status, createdAt),
  CHECK (status IN (
    'queued', 'processing', 'sent',
    'review', 'expired', 'cancelled'
  ))
);


-- Persistent public correspondence abuse protection.
-- No raw IP addresses or verification credentials are stored.
CREATE TABLE IF NOT EXISTS skipper_public_rate_limits (
  bucketKey CHAR(64)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  windowStart BIGINT UNSIGNED NOT NULL,
  requestCount INT UNSIGNED NOT NULL DEFAULT 1,
  expiresAt DATETIME NOT NULL,
  PRIMARY KEY (bucketKey, windowStart),
  KEY idx_skipper_rate_limit_expiry (expiresAt)
);
