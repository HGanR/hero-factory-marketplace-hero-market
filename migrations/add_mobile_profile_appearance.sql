-- Apply explicitly to the existing mobile account database before enabling uploads.
CREATE TABLE IF NOT EXISTS mobile_profile_appearance (
  account_type ENUM('administrator','member') NOT NULL,
  account_identifier VARBINARY(400) NOT NULL,
  banner_data MEDIUMTEXT NULL,
  avatar_data MEDIUMTEXT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (account_type, account_identifier)
);
