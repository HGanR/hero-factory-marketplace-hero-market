-- Explicit migration. No authorization is granted by installing this table.
CREATE TABLE IF NOT EXISTS skipper_automatic_correspondence_authorizations (
  workflow VARCHAR(32) NOT NULL,
  pilotRecipient VARCHAR(254) NOT NULL,
  authorizedBy BIGINT NOT NULL,
  authorizedAt DATETIME NOT NULL,
  expiresAt DATETIME NOT NULL,
  revokedAt DATETIME NULL,
  PRIMARY KEY (workflow),
  CHECK (workflow IN ('registration_outreach','incoming_reply'))
);
CREATE TABLE IF NOT EXISTS skipper_correspondence_preferences (
  memberId BIGINT NOT NULL,
  recipientEmail VARCHAR(254) NOT NULL,
  consentRecordedAt DATETIME NULL,
  suppressedAt DATETIME NULL,
  PRIMARY KEY (memberId)
);
