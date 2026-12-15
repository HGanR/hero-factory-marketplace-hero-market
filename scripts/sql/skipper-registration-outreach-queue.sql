-- Apply explicitly after schema review; no existing accounts are backfilled.
CREATE TABLE IF NOT EXISTS skipper_registration_outreach_queue (
  memberId BIGINT NOT NULL,
  dueAt DATETIME NOT NULL,
  status ENUM('queued','processing','sent','suppressed','review') NOT NULL DEFAULT 'queued',
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (memberId),
  KEY skipper_registration_due (status, dueAt)
);
