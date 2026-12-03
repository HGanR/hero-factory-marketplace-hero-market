CREATE TABLE IF NOT EXISTS world_property_drafts (
 id VARCHAR(36) NOT NULL PRIMARY KEY,
 environment VARCHAR(32) NOT NULL,
 owner_id INT NOT NULL,
 asset_id VARCHAR(36) NOT NULL,
 sign_name VARCHAR(80) NOT NULL DEFAULT '',
 wall_color CHAR(7) NOT NULL,
 trim_color CHAR(7) NOT NULL,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY property_owner_asset (environment, owner_id, asset_id)
);
