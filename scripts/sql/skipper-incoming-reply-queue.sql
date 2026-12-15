-- Explicit migration. Installation does not enable sending.

CREATE TABLE IF NOT EXISTS skipper_incoming_reply_queue (
  incomingId CHAR(64) NOT NULL,
  agentId VARCHAR(191) NOT NULL,
  memberId BIGINT NOT NULL,
  gmailMessageId VARCHAR(191) NOT NULL,
  gmailThreadId VARCHAR(191) NOT NULL,
  status ENUM(
    'queued',
    'processing',
    'sent',
    'suppressed',
    'review'
  ) NOT NULL DEFAULT 'queued',
  claimId CHAR(36) NULL,
  reservationId VARCHAR(191) NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  claimedAt DATETIME NULL,
  completedAt DATETIME NULL,
  PRIMARY KEY (incomingId),
  UNIQUE KEY uq_skipper_reply_message (agentId, gmailMessageId),
  KEY idx_skipper_reply_status (status, createdAt)
);
