-- SKIPPER commercial recovery journal.
-- Additive staged migration.
-- Do not apply automatically.
-- Journal writes must share the recovery transaction.
-- No correspondence content or credentials may be stored.

CREATE TABLE IF NOT EXISTS skipper_commercial_recovery_journal (
  requestId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin
    NOT NULL PRIMARY KEY,

  administratorId BIGINT UNSIGNED NOT NULL,

  operation ENUM(
    'registration_reconciliation',
    'incoming_reply_review',
    'scheduler_ownership_review'
  ) NOT NULL,

  targetId VARCHAR(64)
    CHARACTER SET ascii COLLATE ascii_bin
    NOT NULL,

  claimId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin
    NULL,

  evidenceDigest CHAR(64)
    CHARACTER SET ascii COLLATE ascii_bin
    NOT NULL,

  decision ENUM(
    'held',
    'rejected',
    'registration_corrected'
  ) NOT NULL,

  reasonCode VARCHAR(80)
    CHARACTER SET ascii COLLATE ascii_bin
    NOT NULL,

  affectedRows INT UNSIGNED NOT NULL DEFAULT 0,

  policyVersion SMALLINT UNSIGNED NOT NULL DEFAULT 1,

  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

  INDEX idx_skipper_recovery_target (
    operation,
    targetId,
    createdAt
  ),

  INDEX idx_skipper_recovery_admin (
    administratorId,
    createdAt
  )
);
