-- STAGED MIGRATION ONLY.
-- Do not execute against production without release approval.

CREATE TABLE IF NOT EXISTS skipper_workforce_governance (
  agentId VARCHAR(36) NOT NULL,
  adminUserId INT NOT NULL,
  creationApprovalId VARCHAR(36) NOT NULL,
  lifecycleStatus ENUM(
    'draft',
    'training',
    'examination',
    'ready',
    'active',
    'suspended',
    'retired'
  ) NOT NULL DEFAULT 'draft',
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  activationApprovalId VARCHAR(36) NULL,
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (agentId),
  UNIQUE KEY workforce_creation_approval_unique (
    creationApprovalId
  ),
  UNIQUE KEY workforce_activation_approval_unique (
    activationApprovalId
  ),
  KEY workforce_owner_status_idx (
    adminUserId,
    lifecycleStatus
  )
);
