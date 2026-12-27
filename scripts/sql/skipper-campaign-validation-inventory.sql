-- SKIPPER read-only validation inventory; no application rows are retrieved.
-- NOT_VISIBLE does not prove absence if the connected account lacks visibility.
-- Do not apply DDL based only on this result; verify definitions and grants.
SELECT DATABASE() AS selected_schema, CURRENT_USER() AS authenticated_account,
       'skipper_validation' AS required_schema;
SELECT e.object_kind, e.expected_table,
       CASE WHEN t.TABLE_NAME IS NULL THEN 'NOT_VISIBLE'
            WHEN t.TABLE_TYPE = 'BASE TABLE' THEN 'VISIBLE_BASE_TABLE'
            ELSE 'UNEXPECTED_OBJECT_TYPE' END AS inventory_status
FROM (
SELECT 'marketplace_users' AS expected_table, 'foundation' AS object_kind
UNION ALL
SELECT 'email_notifications' AS expected_table, 'foundation' AS object_kind
UNION ALL
SELECT 'executive_agent_audit_logs' AS expected_table, 'foundation' AS object_kind
UNION ALL
SELECT 'executive_agent_approvals' AS expected_table, 'foundation' AS object_kind
UNION ALL
SELECT 'skipper_autonomous_correspondence_authorizations' AS expected_table, 'foundation' AS object_kind
UNION ALL
SELECT 'skipper_autonomous_correspondence_enrollments' AS expected_table, 'foundation' AS object_kind
UNION ALL
SELECT 'skipper_automatic_correspondence_authorizations' AS expected_table, 'foundation' AS object_kind
UNION ALL
SELECT 'skipper_correspondence_preferences' AS expected_table, 'foundation' AS object_kind
UNION ALL
SELECT 'skipper_correspondence_sync_reservations' AS expected_table, 'foundation' AS object_kind
UNION ALL
SELECT 'skipper_email_verifications' AS expected_table, 'foundation' AS object_kind
UNION ALL
SELECT 'skipper_governance_requests' AS expected_table, 'foundation' AS object_kind
UNION ALL
SELECT 'skipper_registration_outreach_queue' AS expected_table, 'foundation' AS object_kind
UNION ALL
SELECT 'skipper_commercial_scheduler_lock' AS expected_table, 'foundation' AS object_kind
UNION ALL
SELECT 'skipper_commercial_scheduler_runs' AS expected_table, 'foundation' AS object_kind
UNION ALL
SELECT 'skipper_incoming_correspondence' AS expected_table, 'foundation' AS object_kind
UNION ALL
SELECT 'skipper_incoming_reply_queue' AS expected_table, 'foundation' AS object_kind
UNION ALL
SELECT 'skipper_workforce_governance' AS expected_table, 'foundation' AS object_kind
UNION ALL
SELECT 'skipper_workforce_identity' AS expected_table, 'foundation' AS object_kind
UNION ALL
SELECT 'skipper_workforce_principals' AS expected_table, 'foundation' AS object_kind
UNION ALL
SELECT 'skipper_campaign_scopes' AS expected_table, 'campaign' AS object_kind
UNION ALL
SELECT 'skipper_campaign_authority_bindings' AS expected_table, 'campaign' AS object_kind
UNION ALL
SELECT 'skipper_campaign_recipients' AS expected_table, 'campaign' AS object_kind
UNION ALL
SELECT 'skipper_campaign_recipient_snapshots' AS expected_table, 'campaign' AS object_kind
UNION ALL
SELECT 'skipper_campaign_transmission_attempts' AS expected_table, 'campaign' AS object_kind
UNION ALL
SELECT 'skipper_campaign_recovery_journal' AS expected_table, 'campaign' AS object_kind
UNION ALL
SELECT 'skipper_incoming_message_ownership' AS expected_table, 'campaign' AS object_kind
UNION ALL
SELECT 'skipper_campaign_incoming_correspondence' AS expected_table, 'campaign' AS object_kind
UNION ALL
SELECT 'skipper_campaign_incoming_scan_checkpoints' AS expected_table, 'campaign' AS object_kind
UNION ALL
SELECT 'skipper_campaign_reply_queue' AS expected_table, 'campaign' AS object_kind
UNION ALL
SELECT 'skipper_campaign_reply_attempts' AS expected_table, 'campaign' AS object_kind
) e
LEFT JOIN information_schema.TABLES t
  ON t.TABLE_SCHEMA = 'skipper_validation'
 AND BINARY t.TABLE_NAME = BINARY e.expected_table
ORDER BY e.object_kind, e.expected_table;

-- Compare actual column types, nullability, defaults and collations to staged sources.
SELECT TABLE_NAME, COLUMN_NAME, ORDINAL_POSITION, COLUMN_TYPE, IS_NULLABLE,
       COLUMN_DEFAULT, COLLATION_NAME, EXTRA
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = 'skipper_validation' AND TABLE_NAME IN ('marketplace_users', 'email_notifications', 'executive_agent_audit_logs', 'executive_agent_approvals', 'skipper_autonomous_correspondence_authorizations', 'skipper_autonomous_correspondence_enrollments', 'skipper_automatic_correspondence_authorizations', 'skipper_correspondence_preferences', 'skipper_correspondence_sync_reservations', 'skipper_email_verifications', 'skipper_governance_requests', 'skipper_registration_outreach_queue', 'skipper_commercial_scheduler_lock', 'skipper_commercial_scheduler_runs', 'skipper_incoming_correspondence', 'skipper_incoming_reply_queue', 'skipper_workforce_governance', 'skipper_workforce_identity', 'skipper_workforce_principals', 'skipper_campaign_scopes', 'skipper_campaign_authority_bindings', 'skipper_campaign_recipients', 'skipper_campaign_recipient_snapshots', 'skipper_campaign_transmission_attempts', 'skipper_campaign_recovery_journal', 'skipper_incoming_message_ownership', 'skipper_campaign_incoming_correspondence', 'skipper_campaign_incoming_scan_checkpoints', 'skipper_campaign_reply_queue', 'skipper_campaign_reply_attempts')
ORDER BY TABLE_NAME, ORDINAL_POSITION;

-- Includes the two queue-ownership indexes; check key ordering and uniqueness.
SELECT TABLE_NAME, INDEX_NAME, NON_UNIQUE, SEQ_IN_INDEX, COLUMN_NAME, SUB_PART
FROM information_schema.STATISTICS
WHERE TABLE_SCHEMA = 'skipper_validation' AND TABLE_NAME IN ('marketplace_users', 'email_notifications', 'executive_agent_audit_logs', 'executive_agent_approvals', 'skipper_autonomous_correspondence_authorizations', 'skipper_autonomous_correspondence_enrollments', 'skipper_automatic_correspondence_authorizations', 'skipper_correspondence_preferences', 'skipper_correspondence_sync_reservations', 'skipper_email_verifications', 'skipper_governance_requests', 'skipper_registration_outreach_queue', 'skipper_commercial_scheduler_lock', 'skipper_commercial_scheduler_runs', 'skipper_incoming_correspondence', 'skipper_incoming_reply_queue', 'skipper_workforce_governance', 'skipper_workforce_identity', 'skipper_workforce_principals', 'skipper_campaign_scopes', 'skipper_campaign_authority_bindings', 'skipper_campaign_recipients', 'skipper_campaign_recipient_snapshots', 'skipper_campaign_transmission_attempts', 'skipper_campaign_recovery_journal', 'skipper_incoming_message_ownership', 'skipper_campaign_incoming_correspondence', 'skipper_campaign_incoming_scan_checkpoints', 'skipper_campaign_reply_queue', 'skipper_campaign_reply_attempts')
ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX;

SELECT TABLE_NAME, CONSTRAINT_NAME, CONSTRAINT_TYPE
FROM information_schema.TABLE_CONSTRAINTS
WHERE TABLE_SCHEMA = 'skipper_validation' AND TABLE_NAME IN ('marketplace_users', 'email_notifications', 'executive_agent_audit_logs', 'executive_agent_approvals', 'skipper_autonomous_correspondence_authorizations', 'skipper_autonomous_correspondence_enrollments', 'skipper_automatic_correspondence_authorizations', 'skipper_correspondence_preferences', 'skipper_correspondence_sync_reservations', 'skipper_email_verifications', 'skipper_governance_requests', 'skipper_registration_outreach_queue', 'skipper_commercial_scheduler_lock', 'skipper_commercial_scheduler_runs', 'skipper_incoming_correspondence', 'skipper_incoming_reply_queue', 'skipper_workforce_governance', 'skipper_workforce_identity', 'skipper_workforce_principals', 'skipper_campaign_scopes', 'skipper_campaign_authority_bindings', 'skipper_campaign_recipients', 'skipper_campaign_recipient_snapshots', 'skipper_campaign_transmission_attempts', 'skipper_campaign_recovery_journal', 'skipper_incoming_message_ownership', 'skipper_campaign_incoming_correspondence', 'skipper_campaign_incoming_scan_checkpoints', 'skipper_campaign_reply_queue', 'skipper_campaign_reply_attempts')
ORDER BY TABLE_NAME, CONSTRAINT_NAME;

-- Check expressions are not proven by constraint names alone.
-- For each visible staged table compare SHOW CREATE TABLE against its source.
-- Verify the authorityKind, campaignRequestId and campaignRunId alterations
-- independently of table presence; partial stages require manual reconciliation.
