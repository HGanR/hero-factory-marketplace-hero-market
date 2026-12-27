"use strict";

// Offline planning only: never imports a database driver, connects to TiDB,
// runs DDL, reads application rows, or enables any execution capability.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");

const SCHEMA = "skipper_validation";
const ROOT = path.join(__dirname, "sql");

// Ordered, reviewed source files; changing a source requires re-review of
// its digest. Do not glob for migrations or include an existing-table conversion here.
const STAGES = Object.freeze([
  ["scope", "skipper-campaign-scope-v3-fresh-staged.sql", "60ef58cab2d6243c59ba24452b88c546f684c5f8d826d4340047c5f0b0d4afc8", ["skipper_campaign_scopes", "skipper_campaign_authority_bindings", "skipper_campaign_recipients"]],
  ["authority-classification", "skipper-campaign-authority-classification-staged.sql", "d7aaf66ae459d1ca56bf87a727d8ea50fc88c90d353329bbb1f7d083d94f40ab", []],
  ["recipient-completion", "skipper-campaign-recipient-completion-staged.sql", "fa0c68196599e6c8af6c6a07e6197414dbb7e766e83ac33485e597e441d0077d", ["skipper_campaign_recipient_snapshots"]],
  ["queue-ownership", "skipper-campaign-queue-ownership-staged.sql", "aa75ef02d2ac21445913d09b0cb16fd652910f45d4c688a197e6dbc2c66ddec7", []],
  ["execution-binding", "skipper-campaign-execution-binding-staged.sql", "3852eb8c53322f044a1441cab647e1130e5d1b327a447baf0e87f20add9e096b", []],
  ["transmission-attempt", "skipper-campaign-transmission-attempt-staged.sql", "7122a00a75e639facff9ddcb14d6f60f6c09406e34df7dfc888ba902ceeb113f", ["skipper_campaign_transmission_attempts"]],
  ["recovery-journal", "skipper-campaign-recovery-journal-staged.sql", "dc18469d1ef8757d82a1f54018aedcaa06f27e680d9a6868f6554076db861a97", ["skipper_campaign_recovery_journal"]],
  ["message-ownership", "skipper-incoming-message-ownership-staged.sql", "d5d7b81934bf4df689e547d32d21fedc6657777362dd58ecefd8c78bc5ca395d", ["skipper_incoming_message_ownership"]],
  ["incoming-correspondence", "skipper-campaign-incoming-correspondence-staged.sql", "e2e58822193ce31039d51f033873288e2a9b64dddca25bacbd9a1623d588cf0c", ["skipper_campaign_incoming_correspondence"]],
  ["incoming-checkpoints", "skipper-campaign-incoming-scan-checkpoint-staged.sql", "5baf45d0517deffb19b24bc893f5f3096bfc7795c94ce71eab21a9a5d9ba768a", ["skipper_campaign_incoming_scan_checkpoints"]],
  ["reply-queue", "skipper-campaign-reply-queue-staged.sql", "a87d7d2b5b815380ce61ea2fab545b1ea63575635c8c1df99b59863f71fb6f08", ["skipper_campaign_reply_queue"]],
  ["reply-attempt", "skipper-campaign-reply-attempt-staged.sql", "ab0cb106425b344e3957d2578d1f17a778bd36dbfb0928f5c6dba22514b7af11", ["skipper_campaign_reply_attempts"]]
].map(([id, file, sha256, creates]) => Object.freeze({ id, file, sha256, creates: Object.freeze(creates) })));

const PREREQUISITES = Object.freeze([
  "marketplace_users", "email_notifications",
  "executive_agent_audit_logs", "executive_agent_approvals",
  "skipper_autonomous_correspondence_authorizations",
  "skipper_autonomous_correspondence_enrollments",
  "skipper_automatic_correspondence_authorizations",
  "skipper_correspondence_preferences", "skipper_correspondence_sync_reservations",
  "skipper_email_verifications", "skipper_governance_requests",
  "skipper_registration_outreach_queue", "skipper_commercial_scheduler_lock",
  "skipper_commercial_scheduler_runs", "skipper_incoming_correspondence",
  "skipper_incoming_reply_queue", "skipper_workforce_governance",
  "skipper_workforce_identity", "skipper_workforce_principals"
]);

const ALTERATIONS = Object.freeze([
  { stage: "authority-classification", table: "skipper_autonomous_correspondence_authorizations", column: "authorityKind", constraint: "skipper_authority_kind_check" },
  { stage: "queue-ownership", table: "skipper_registration_outreach_queue", column: "campaignRequestId", index: "idx_skipper_queue_campaign_status" },
  { stage: "execution-binding", table: "skipper_registration_outreach_queue", column: "campaignRunId", index: "idx_skipper_queue_campaign_run" }
].map(Object.freeze));
const CAMPAIGN_TABLES = Object.freeze(STAGES.flatMap(stage => stage.creates));
const literal = value => "'" + value + "'";
const list = values => values.map(literal).join(", ");
const qualify = table => "`" + SCHEMA + "`.`" + table + "`";

function verifiedSource(stage) {
  const content = fs.readFileSync(path.join(ROOT, stage.file), "utf8");
  if (createHash("sha256").update(content).digest("hex") !== stage.sha256) {
    throw new Error("STAGED_SQL_DIGEST_MISMATCH: " + stage.file);
  }
  return content;
}

function inventorySql() {
  const expected = [...PREREQUISITES.map(table => [table, "foundation"]),
    ...CAMPAIGN_TABLES.map(table => [table, "campaign"])];
  const expectedRows = expected.map(([table, kind]) =>
    "SELECT " + literal(table) + " AS expected_table, " + literal(kind) + " AS object_kind"
  ).join("\nUNION ALL\n");
  const allTables = list(expected.map(([table]) => table));
  return `-- SKIPPER read-only validation inventory; no application rows are retrieved.
-- NOT_VISIBLE does not prove absence if the connected account lacks visibility.
-- Do not apply DDL based only on this result; verify definitions and grants.
SELECT DATABASE() AS selected_schema, CURRENT_USER() AS authenticated_account,
       ${literal(SCHEMA)} AS required_schema;
SELECT e.object_kind, e.expected_table,
       CASE WHEN t.TABLE_NAME IS NULL THEN 'NOT_VISIBLE'
            WHEN t.TABLE_TYPE = 'BASE TABLE' THEN 'VISIBLE_BASE_TABLE'
            ELSE 'UNEXPECTED_OBJECT_TYPE' END AS inventory_status
FROM (
${expectedRows}
) e
LEFT JOIN information_schema.TABLES t
  ON t.TABLE_SCHEMA = ${literal(SCHEMA)}
 AND BINARY t.TABLE_NAME = BINARY e.expected_table
ORDER BY e.object_kind, e.expected_table;

-- Compare actual column types, nullability, defaults and collations to staged sources.
SELECT TABLE_NAME, COLUMN_NAME, ORDINAL_POSITION, COLUMN_TYPE, IS_NULLABLE,
       COLUMN_DEFAULT, COLLATION_NAME, EXTRA
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = ${literal(SCHEMA)} AND TABLE_NAME IN (${allTables})
ORDER BY TABLE_NAME, ORDINAL_POSITION;

-- Includes the two queue-ownership indexes; check key ordering and uniqueness.
SELECT TABLE_NAME, INDEX_NAME, NON_UNIQUE, SEQ_IN_INDEX, COLUMN_NAME, SUB_PART
FROM information_schema.STATISTICS
WHERE TABLE_SCHEMA = ${literal(SCHEMA)} AND TABLE_NAME IN (${allTables})
ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX;

SELECT TABLE_NAME, CONSTRAINT_NAME, CONSTRAINT_TYPE
FROM information_schema.TABLE_CONSTRAINTS
WHERE TABLE_SCHEMA = ${literal(SCHEMA)} AND TABLE_NAME IN (${allTables})
ORDER BY TABLE_NAME, CONSTRAINT_NAME;

-- Check expressions are not proven by constraint names alone.
-- For each visible staged table compare SHOW CREATE TABLE against its source.
-- Verify the authorityKind, campaignRequestId and campaignRunId alterations
-- independently of table presence; partial stages require manual reconciliation.
`;
}

function previewSql(ids) {
  if (!Array.isArray(ids) || ids.length === 0 ||
      new Set(ids).size !== ids.length ||
      ids.some(id => !STAGES.some(stage => stage.id === id))) {
    throw new Error("EXPLICIT_UNIQUE_STAGE_IDS_REQUIRED");
  }
  // Validate every selected source before returning any DDL. Remove comments
  // before splitting: the reviewed statements have no semicolons in literals.
  const chunks = STAGES.filter(stage => ids.includes(stage.id)).map(stage => {
    const statements = verifiedSource(stage).replace(/^\s*--.*$/gm, "").trim().split(";").map(s => s.trim()).filter(Boolean);
    const creates = [];
    let alterations = 0;
    let indexes = 0;
    const target = ALTERATIONS.find(item => item.stage === stage.id);
    const qualified = statements.map(statement => {
      let m = /^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(skipper_[a-z_]+)(\s*\([\s\S]+)$/i.exec(statement);
      if (m && stage.creates.includes(m[1])) {
        creates.push(m[1]);
        // Never hide an already-existing table of unknown shape.
        return "CREATE TABLE " + qualify(m[1]) + m[2] + ";";
      }
      m = /^ALTER\s+TABLE\s+(skipper_[a-z_]+)(\s+ADD\s+[\s\S]+)$/i.exec(statement);
      if (m && target && m[1] === target.table) {
        alterations++;
        return "ALTER TABLE " + qualify(m[1]) + m[2] + ";";
      }
      m = /^(CREATE\s+INDEX\s+)([a-z_]+)(\s+ON\s+)(skipper_[a-z_]+)(\s*\([\s\S]+)$/i.exec(statement);
      if (m && target && m[2] === target.index && m[4] === target.table) {
        indexes++;
        return m[1] + m[2] + m[3] + qualify(m[4]) + m[5] + ";";
      }
      throw new Error("UNREVIEWED_SQL_STATEMENT: " + stage.file);
    });
    if (JSON.stringify(creates) !== JSON.stringify(stage.creates) ||
        alterations !== (target ? target.constraint ? 2 : 1 : 0) ||
        indexes !== (target?.index ? 1 : 0)) {
      throw new Error("UNREVIEWED_SQL_SHAPE: " + stage.file);
    }
    return "-- Stage: " + stage.id + " (" + stage.file + ")\n" + qualified.join("\n\n");
  });
  return "-- REVIEW ONLY: V2/V3 fresh validation schema only. NOT approved for execution.\n" +
    "-- Confirm actual cluster, privileges, absent objects and compatible foundations.\n" +
    "-- DDL is not atomic across stages; stop on the first error. Never rerun a partial stage.\n" +
    "-- No database connection, data backfill, authority grant, scheduling or transmission.\n\n" +
    chunks.join("\n\n") + "\n";
}

function main(args) {
  if (args.length === 1 && args[0] === "--inventory") return inventorySql();
  if (args.length === 1 && args[0] === "--manifest") {
    STAGES.forEach(verifiedSource);
    return JSON.stringify({ schema: SCHEMA, fingerprintVersions: [2, 3], stages: STAGES, prerequisites: PREREQUISITES, alterations: ALTERATIONS }, null, 2) + "\n";
  }
  if (args[0] === "--preview" && args.length > 1) return previewSql(args.slice(1));
  throw new Error("Usage: node scripts/skipper-campaign-migration-plan.cjs --inventory | --manifest | --preview <stage-id> [...]");
}

if (require.main === module) {
  try { process.stdout.write(main(process.argv.slice(2))); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { SCHEMA, STAGES, PREREQUISITES, CAMPAIGN_TABLES, ALTERATIONS, inventorySql, previewSql, main };
