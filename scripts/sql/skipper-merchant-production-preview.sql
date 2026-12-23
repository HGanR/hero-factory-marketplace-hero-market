-- Isolated preview database only. Do not run on production during validation.
CREATE TABLE IF NOT EXISTS skipper_merchant_requests (
  id CHAR(36) NOT NULL PRIMARY KEY,
  admin_user_id BIGINT NOT NULL,
  brief_json TEXT NOT NULL,
  request_hash CHAR(64) NOT NULL,
  state VARCHAR(16) NOT NULL DEFAULT 'queued',
  worker_id CHAR(32) NULL,
  local_project_id CHAR(32) NULL,
  civil_progress_json TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY skipper_merchant_owner_state (admin_user_id,state,created_at)
);
