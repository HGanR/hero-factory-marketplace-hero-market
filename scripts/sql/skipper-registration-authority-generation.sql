-- Explicit additive migration; do not run on production without review.
-- Legacy pilot claims remain NULL. Only the autonomous worker uses this column.
ALTER TABLE skipper_registration_outreach_queue
  ADD COLUMN authorityGeneration CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL;
