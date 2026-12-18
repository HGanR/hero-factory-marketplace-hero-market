-- SKIPPER persistent executive governance journal.
-- Explicit migration only.
-- Installation grants no authority.
-- Installation enables no execution.
-- No historical requests are backfilled.

CREATE TABLE IF NOT EXISTS
skipper_governance_requests (
  requestId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  adminUserId BIGINT NOT NULL,

  workflow VARCHAR(32)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  action VARCHAR(16)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  requestFingerprint CHAR(64)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

  expectedAuthorityGeneration CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NULL,

  status VARCHAR(16)
    CHARACTER SET ascii COLLATE ascii_bin
    NOT NULL DEFAULT 'pending',

  auditId CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NULL,

  resultingAuthorityGeneration CHAR(36)
    CHARACTER SET ascii COLLATE ascii_bin NULL,

  rejectionCode VARCHAR(64)
    CHARACTER SET ascii COLLATE ascii_bin NULL,

  createdAt DATETIME NOT NULL,

  resolvedAt DATETIME NULL,

  PRIMARY KEY (requestId),

  UNIQUE KEY skipper_governance_request_audit (
    auditId
  ),

  UNIQUE KEY skipper_governance_request_generation (
    resultingAuthorityGeneration
  ),

  KEY skipper_governance_request_admin (
    adminUserId,
    status,
    createdAt
  ),

  CHECK (
    adminUserId > 0
    AND adminUserId <= 2147483647
  ),

  CHECK (
    workflow IN (
      'registration_outreach',
      'incoming_reply'
    )
  ),

  CHECK (
    action IN (
      'grant',
      'suspend',
      'resume',
      'revoke'
    )
  ),

  CHECK (
    action = 'grant'
    OR expectedAuthorityGeneration IS NOT NULL
  ),

  CHECK (
    resultingAuthorityGeneration IS NULL
    OR expectedAuthorityGeneration IS NULL
    OR resultingAuthorityGeneration <>
       expectedAuthorityGeneration
  ),

  CHECK (
    resolvedAt IS NULL
    OR resolvedAt >= createdAt
  ),

  CHECK (
    (
      status = 'pending'
      AND auditId IS NULL
      AND resultingAuthorityGeneration IS NULL
      AND rejectionCode IS NULL
      AND resolvedAt IS NULL
    )
    OR
    (
      status = 'committed'
      AND auditId IS NOT NULL
      AND resultingAuthorityGeneration IS NOT NULL
      AND rejectionCode IS NULL
      AND resolvedAt IS NOT NULL
    )
    OR
    (
      status = 'rejected'
      AND auditId IS NULL
      AND resultingAuthorityGeneration IS NULL
      AND rejectionCode IS NOT NULL
      AND resolvedAt IS NOT NULL
    )
  )
);
