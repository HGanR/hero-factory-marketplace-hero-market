CREATE TABLE IF NOT EXISTS `reality_dossier_acknowledgments` (
  `admin_user_id` INT NOT NULL,
  `contact_id` VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `revision` BIGINT UNSIGNED NOT NULL,
  `acknowledged_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`admin_user_id`, `contact_id`, `revision`)
);
