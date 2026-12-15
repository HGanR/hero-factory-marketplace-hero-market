CREATE TABLE IF NOT EXISTS skipper_commercial_scheduler_lock (
  lockId VARCHAR(64) NOT NULL PRIMARY KEY,
  ownerId CHAR(36) NULL,
  acquiredAt DATETIME NULL
);

CREATE TABLE IF NOT EXISTS skipper_commercial_scheduler_runs (
  runId CHAR(36) NOT NULL PRIMARY KEY,
  status ENUM(
    'running',
    'completed',
    'deferred',
    'review'
  ) NOT NULL DEFAULT 'running',
  stage VARCHAR(40) NOT NULL,
  startedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completedAt DATETIME NULL,
  synchronizedCount INT UNSIGNED NOT NULL DEFAULT 0,
  registrationSentCount INT UNSIGNED NOT NULL DEFAULT 0,
  replySentCount INT UNSIGNED NOT NULL DEFAULT 0,
  reviewCount INT UNSIGNED NOT NULL DEFAULT 0,
  outcomeCode VARCHAR(80) NULL,
  INDEX idx_skipper_scheduler_status (status, startedAt)
);

CREATE TABLE IF NOT EXISTS skipper_commercial_sync_checkpoint (
  mailboxKey CHAR(64) NOT NULL PRIMARY KEY,
  nextPageToken TEXT NULL,
  scanStartedAt DATETIME NULL,
  pagesProcessed INT UNSIGNED NOT NULL DEFAULT 0,
  messagesProcessed INT UNSIGNED NOT NULL DEFAULT 0,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
