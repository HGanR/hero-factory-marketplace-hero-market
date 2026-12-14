-- SKIPPER incoming correspondence.
-- Staged migration: requires explicit database authorization.

CREATE TABLE IF NOT EXISTS skipper_incoming_correspondence (
  id CHAR(64) NOT NULL,
  agentId VARCHAR(36) NOT NULL,
  gmailMessageId VARCHAR(191) NOT NULL,
  gmailThreadId VARCHAR(191) NOT NULL,
  senderEmail VARCHAR(320) NOT NULL,
  memberId INT NULL,
  outboundNotificationId VARCHAR(191) NULL,
  subject VARCHAR(998) NOT NULL,
  bodyEncrypted MEDIUMTEXT NULL,
  receivedAt DATETIME NOT NULL,
  classification VARCHAR(40) NOT NULL DEFAULT 'UNCLASSIFIED',
  reviewStatus VARCHAR(40) NOT NULL DEFAULT 'PENDING',
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY skipper_inbound_message_uidx
    (agentId, gmailMessageId),
  KEY skipper_inbound_member_idx
    (memberId, receivedAt),
  KEY skipper_inbound_thread_idx
    (agentId, gmailThreadId),
  KEY skipper_inbound_review_idx
    (reviewStatus, receivedAt)
);


-- Independent incoming synchronization reservations.
-- No changes to outgoing approval or send reservations.

CREATE TABLE IF NOT EXISTS
  skipper_correspondence_sync_reservations (
    mailboxKey CHAR(64) NOT NULL,
    ownerId CHAR(36) NULL,
    writeFence BIGINT UNSIGNED NOT NULL DEFAULT 0,
    leaseExpiresAt DATETIME(6) NOT NULL,
    nextAllowedAt DATETIME(6) NOT NULL,
    PRIMARY KEY (mailboxKey)
  );
