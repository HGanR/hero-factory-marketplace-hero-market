-- SKIPPER dedicated OAuth replay protection.
-- Apply only to an explicitly authorized database.

CREATE TABLE IF NOT EXISTS skipper_oauth_consumed_states (
  stateHash CHAR(64) NOT NULL,
  consumedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (stateHash),
  KEY skipper_oauth_consumed_at_idx (consumedAt)
);
