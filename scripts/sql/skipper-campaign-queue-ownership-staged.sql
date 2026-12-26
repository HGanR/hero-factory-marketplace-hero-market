-- SKIPPER campaign queue ownership.
-- STAGED ONLY: validate in skipper_validation before release.
-- Do not execute against the production database.
-- This migration is not automatically rerunnable.

ALTER TABLE skipper_registration_outreach_queue
  ADD COLUMN campaignRequestId
    CHAR(36)
    CHARACTER SET ascii
    COLLATE ascii_bin
    NULL DEFAULT NULL;

CREATE INDEX idx_skipper_queue_campaign_status
  ON skipper_registration_outreach_queue (
    campaignRequestId,
    status,
    dueAt
  );
