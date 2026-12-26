-- SKIPPER persistent campaign execution binding.
--
-- STAGED ONLY.
-- Validate in skipper_validation before release.
-- Do not execute against production.
-- Not automatically rerunnable.
--
-- Existing legacy and historical campaign records
-- retain NULL execution identities.
--
-- Never backfill execution ownership by inference.
-- Existing unresolved campaign claims require
-- explicit reconciliation before activation.

ALTER TABLE skipper_registration_outreach_queue
  ADD COLUMN campaignRunId
    CHAR(36)
    CHARACTER SET ascii
    COLLATE ascii_bin
    NULL DEFAULT NULL;

CREATE INDEX idx_skipper_queue_campaign_run
  ON skipper_registration_outreach_queue (
    campaignRunId,
    status
  );
