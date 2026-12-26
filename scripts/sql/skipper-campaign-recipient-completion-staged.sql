-- Staged migration only.
-- Requires explicit database migration approval.
-- No recipient backfill or authorization changes.

CREATE TABLE IF NOT EXISTS
skipper_campaign_recipient_snapshots (
  requestId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  initialAuthorityGeneration CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  recipientCount BIGINT UNSIGNED NOT NULL,

  completedAt DATETIME NOT NULL,

  PRIMARY KEY (requestId),

  UNIQUE KEY skipper_snapshot_initial_generation (
    initialAuthorityGeneration
  ),

  CHECK (recipientCount >= 0)
);
