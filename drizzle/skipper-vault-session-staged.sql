-- Apply only after backup and database compatibility verification.
CREATE TABLE IF NOT EXISTS skipper_vault_sessions (
  tokenHash CHAR(64) NOT NULL PRIMARY KEY,
  userId INT NOT NULL,
  expiresAt BIGINT NOT NULL,
  lastSeenAt BIGINT NOT NULL,
  revokedAt BIGINT NULL,
  KEY skipper_vault_session_owner (userId, expiresAt)
);
CREATE TABLE IF NOT EXISTS skipper_vault_auth_attempts (
  userId INT NOT NULL PRIMARY KEY,
  windowStart BIGINT NOT NULL,
  attempts INT NOT NULL DEFAULT 0
);
-- All time values are Unix seconds. Never store passwords or raw session tokens.
