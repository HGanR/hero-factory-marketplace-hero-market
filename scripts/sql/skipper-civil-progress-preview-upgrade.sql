-- Isolated preview only; run ONLY if D1's table exists and the column is absent.
-- Inspect information_schema.COLUMNS before applying this migration.
ALTER TABLE skipper_merchant_requests ADD COLUMN civil_progress_json TEXT NULL;
