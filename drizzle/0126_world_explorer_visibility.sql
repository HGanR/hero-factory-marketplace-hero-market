CREATE TABLE IF NOT EXISTS world_explorer_visibility (
  environment VARCHAR(32) NOT NULL,
  asset_key VARCHAR(160) NOT NULL,
  hidden BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (environment, asset_key)
);
