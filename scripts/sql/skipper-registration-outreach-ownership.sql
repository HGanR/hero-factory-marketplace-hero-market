-- TiDB-compatible ownership migration.
-- Apply sequentially after schema inspection.
-- Never automatically reclaim interrupted deliveries.

ALTER TABLE skipper_registration_outreach_queue ADD COLUMN claimId CHAR(36) NULL;
ALTER TABLE skipper_registration_outreach_queue ADD COLUMN claimedAt DATETIME NULL;
ALTER TABLE skipper_registration_outreach_queue ADD COLUMN reservationId VARCHAR(191) NULL;
ALTER TABLE skipper_registration_outreach_queue ADD COLUMN completedAt DATETIME NULL;
ALTER TABLE skipper_registration_outreach_queue ADD UNIQUE KEY skipper_registration_claim (claimId);
