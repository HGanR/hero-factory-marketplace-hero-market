-- Apply only to an isolated validation database after review.
CREATE TABLE IF NOT EXISTS ai_agent_characters (
  agentId VARCHAR(36) NOT NULL PRIMARY KEY,
  userId INT NOT NULL,
  assetId CHAR(36) NOT NULL,
  blobPath VARCHAR(512) NOT NULL,
  sha256 CHAR(64) NOT NULL,
  byteLength INT UNSIGNED NOT NULL,
  animationNames JSON NOT NULL,
  skinCount INT UNSIGNED NOT NULL,
  meshCount INT UNSIGNED NOT NULL,
  defaultClip INT UNSIGNED NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY ai_agent_character_asset_uidx (assetId),
  KEY ai_agent_character_owner_idx (userId)
);
