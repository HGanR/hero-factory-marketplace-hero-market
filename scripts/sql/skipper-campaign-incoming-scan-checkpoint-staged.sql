-- SKIPPER governed campaign incoming scan checkpoint.
--
-- STAGED ONLY.
-- Validate in skipper_validation before release.
-- Requires explicit migration approval.
-- Do not execute against production.
-- Not automatically rerunnable.
--
-- A checkpoint records progress, never execution authority.
-- Every new scheduler run must independently revalidate
-- campaign scope, authority generation and ownership.
--
-- Running and review checkpoints require reconciliation
-- before ownership may be released.
--
-- Never reset unresolved work automatically.

CREATE TABLE skipper_campaign_incoming_scan_checkpoints (
  campaignRequestId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  authorityGeneration CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  scanId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  mailboxKey CHAR(64)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  agentId VARCHAR(191)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  authorizedBy INT UNSIGNED NOT NULL,

  scanState VARCHAR(16)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  checkpointVersion BIGINT UNSIGNED NOT NULL,

  lastRunId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  activeRunId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NULL,

  -- Last fully traversed conversation.
  conversationAfterReservationId CHAR(72)
    CHARACTER SET ascii COLLATE ascii_bin NULL,

  -- Partial conversation continuation.
  -- These fields do not contain the previous run's authority.
  continuationReservationId CHAR(72)
    CHARACTER SET ascii COLLATE ascii_bin NULL,

  continuationThreadId VARCHAR(191)
    CHARACTER SET ascii COLLATE ascii_bin NULL,

  afterProviderMessageId VARCHAR(191)
    CHARACTER SET ascii COLLATE ascii_bin NULL,

  afterInternalDateMs BIGINT UNSIGNED NULL,

  -- Current attempt target for interrupted-run review.
  attemptReservationId CHAR(72)
    CHARACTER SET ascii COLLATE ascii_bin NULL,

  attemptThreadId VARCHAR(191)
    CHARACTER SET ascii COLLATE ascii_bin NULL,

  completedThreadCount INT UNSIGNED NOT NULL DEFAULT 0,

  examinedCount INT UNSIGNED NOT NULL DEFAULT 0,

  excludedCount INT UNSIGNED NOT NULL DEFAULT 0,

  contentNotConfirmedCount INT UNSIGNED NOT NULL DEFAULT 0,

  persistedCount INT UNSIGNED NOT NULL DEFAULT 0,

  outcomeCode VARCHAR(80)
    CHARACTER SET ascii COLLATE ascii_bin NULL,

  scanStartedAt DATETIME(6) NOT NULL,

  scanCompletedAt DATETIME(6) NULL,

  updatedAt DATETIME(6) NOT NULL,

  PRIMARY KEY (
    campaignRequestId,
    authorityGeneration
  ),

  UNIQUE KEY uq_skipper_campaign_scan_id (
    scanId
  ),

  UNIQUE KEY uq_skipper_campaign_scan_active_run (
    activeRunId
  ),

  KEY idx_skipper_campaign_scan_state (
    scanState,
    updatedAt
  ),

  KEY idx_skipper_campaign_scan_last_run (
    lastRunId
  ),

  CHECK (
    scanState IN (
      'running',
      'ready',
      'complete',
      'review'
    )
  ),

  CHECK (
    authorizedBy > 0
    AND authorizedBy <= 2147483647
  ),

  CHECK (
    checkpointVersion >= 1
    AND checkpointVersion <= 9007199254740991
  ),

  CHECK (
    campaignRequestId <> authorityGeneration
    AND scanId <> campaignRequestId
    AND scanId <> authorityGeneration
    AND lastRunId <> campaignRequestId
    AND lastRunId <> authorityGeneration
    AND lastRunId <> scanId
  ),

  -- Unresolved states retain the relevant run identity.
  CHECK (
    (
      scanState IN ('running', 'review')
      AND activeRunId IS NOT NULL
      AND activeRunId = lastRunId
    )
    OR
    (
      scanState IN ('ready', 'complete')
      AND activeRunId IS NULL
    )
  ),

  -- A continuation anchor is either complete or absent.
  CHECK (
    (
      continuationReservationId IS NULL
      AND continuationThreadId IS NULL
      AND afterProviderMessageId IS NULL
      AND afterInternalDateMs IS NULL
    )
    OR
    (
      continuationReservationId IS NOT NULL
      AND continuationThreadId IS NOT NULL
      AND afterProviderMessageId IS NOT NULL
      AND afterInternalDateMs IS NOT NULL
      AND afterInternalDateMs > 0
    )
  ),

  CHECK (
    conversationAfterReservationId IS NULL
    OR continuationReservationId IS NULL
    OR conversationAfterReservationId <
      continuationReservationId
  ),

  -- Attempt targets must be recorded as a complete pair.
  CHECK (
    (
      attemptReservationId IS NULL
      AND attemptThreadId IS NULL
    )
    OR
    (
      attemptReservationId IS NOT NULL
      AND attemptThreadId IS NOT NULL
    )
  ),

  CHECK (
    attemptReservationId IS NULL
    OR conversationAfterReservationId IS NULL
    OR conversationAfterReservationId < attemptReservationId
  ),

  CHECK (
    attemptReservationId IS NULL
    OR continuationReservationId IS NULL
    OR
    (
      attemptReservationId = continuationReservationId
      AND attemptThreadId = continuationThreadId
    )
  ),

  CHECK (
    scanState IN ('running', 'review')
    OR
    (
      attemptReservationId IS NULL
      AND attemptThreadId IS NULL
    )
  ),

  -- Never conceal unconfirmed content in resumable
  -- or successfully completed scan accounting.
  CHECK (
    scanState IN ('running', 'review')
    OR contentNotConfirmedCount = 0
  ),

  CHECK (
    examinedCount =
      excludedCount +
      contentNotConfirmedCount +
      persistedCount
  ),

  CHECK (
    (
      scanState = 'running'
      AND outcomeCode IS NULL
    )
    OR
    (
      scanState <> 'running'
      AND outcomeCode IS NOT NULL
    )
  ),

  CHECK (
    (
      scanState = 'complete'
      AND scanCompletedAt IS NOT NULL
      AND continuationReservationId IS NULL
      AND continuationThreadId IS NULL
      AND afterProviderMessageId IS NULL
      AND afterInternalDateMs IS NULL
    )
    OR
    (
      scanState <> 'complete'
      AND scanCompletedAt IS NULL
    )
  ),

  CHECK (
    updatedAt >= scanStartedAt
  ),

  CHECK (
    scanCompletedAt IS NULL
    OR
    (
      scanCompletedAt >= scanStartedAt
      AND scanCompletedAt <= updatedAt
    )
  )
);
