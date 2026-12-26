-- SKIPPER campaign authority classification.
-- Staged migration only.
-- Requires explicit database migration approval.
-- Apply before enabling campaign governance.
-- Existing authority remains classified as legacy.
-- No campaign authority is granted by this migration.

ALTER TABLE skipper_autonomous_correspondence_authorizations
ADD COLUMN authorityKind VARCHAR(16)
  CHARACTER SET ascii COLLATE ascii_bin
  NOT NULL DEFAULT 'legacy';

ALTER TABLE skipper_autonomous_correspondence_authorizations
ADD CONSTRAINT skipper_authority_kind_check
CHECK (
  authorityKind IN ('legacy', 'campaign')
);
