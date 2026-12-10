-- Staged migration: apply only after database compatibility and backup verification.
CREATE TABLE IF NOT EXISTS skipper_crm_vault (
  clientId VARCHAR(36) NOT NULL,
  userId INT NOT NULL,
  nameIndex CHAR(64) NOT NULL,
  encryptedPayload LONGTEXT NOT NULL,
  sourceUpdatedAt TIMESTAMP NOT NULL,
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (clientId),
  KEY skipper_crm_owner_name (userId, nameIndex)
);
-- Existing clients remain authoritative until all readers and writers are migrated.
-- Do not delete or redact legacy records as part of this migration.
