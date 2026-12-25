-- SKIPPER workforce validation only.
-- Manual administration required.
-- Do not register in automatic production migrations.
-- No principal records or permissions are created here.

CREATE TABLE IF NOT EXISTS
    `skipper_validation`.`skipper_workforce_principals` (
    `principalId` VARCHAR(36) NOT NULL,
    `adminUserId` INT NOT NULL,
    `environment` ENUM(
        'skipper_validation'
    ) NOT NULL,
    `status` ENUM(
        'active',
        'suspended',
        'revoked'
    ) NOT NULL DEFAULT 'suspended',
    `revision` INT UNSIGNED NOT NULL DEFAULT 1,
    `createdAt` TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,
    `updatedAt` TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (`principalId`),

    UNIQUE KEY `skipper_wf_principal_account_unique` (
        `environment`,
        `adminUserId`
    ),

    KEY `skipper_wf_principal_status_idx` (
        `status`
    )
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_bin;
