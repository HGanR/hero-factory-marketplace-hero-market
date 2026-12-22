-- Explicit validation migration only. Run only in skipper_validation.
-- No automatic enrollment, email, permission or production migration.
CREATE TABLE IF NOT EXISTS skipper_entrepreneur_progress (
  memberId BIGINT NOT NULL,
  revision INT UNSIGNED NOT NULL,
  encryptedProgress MEDIUMTEXT NOT NULL,
  reviewedBy BIGINT NOT NULL,
  createdAt DATETIME NOT NULL,
  updatedAt DATETIME NOT NULL,
  expiresAt DATETIME NOT NULL,
  PRIMARY KEY (memberId),
  KEY skipper_entrepreneur_expiry (expiresAt),
  CHECK (memberId > 0 AND revision > 0 AND reviewedBy > 0),
  CHECK (expiresAt > createdAt)
);
