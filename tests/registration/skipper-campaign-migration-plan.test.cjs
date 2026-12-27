const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const plan = require("../../scripts/skipper-campaign-migration-plan.cjs");
const script = path.resolve(__dirname, "../../scripts/skipper-campaign-migration-plan.cjs");

test("all twelve selected staged sources are verified against pinned digests", () => {
  const manifest = JSON.parse(plan.main(["--manifest"]));
  assert.equal(manifest.schema, "skipper_validation");
  assert.deepEqual(manifest.fingerprintVersions, [2, 3]);
  assert.equal(manifest.stages.length, 12);
  assert.equal(new Set(manifest.stages.map(s => s.sha256)).size, 12);
  assert.equal(manifest.stages.flatMap(s => s.creates).length, 11);
  assert.equal(manifest.alterations.length, 3);
});

test("inventory SQL is generated from the manifest and strictly read-only", () => {
  const sql = plan.inventorySql();
  const statements = sql.replace(/^\s*--.*$/gm, "").split(";").map(x => x.trim()).filter(Boolean);
  assert.equal(statements.length, 5);
  assert.ok(statements.every(s => /^SELECT\b/.test(s)));
  for (const table of [...plan.CAMPAIGN_TABLES, ...plan.PREREQUISITES]) assert.ok(sql.includes("'" + table + "'"), table);
  assert.match(sql, /information_schema\.TABLES/);
  assert.match(sql, /information_schema\.COLUMNS/);
  assert.match(sql, /information_schema\.STATISTICS/);
  assert.match(sql, /information_schema\.TABLE_CONSTRAINTS/);
  assert.match(sql, /NOT_VISIBLE/);
  assert.doesNotMatch(sql, /FROM\s+(?:skipper_|marketplace_)/i);
  assert.equal(sql, fs.readFileSync(path.resolve(__dirname, "../../scripts/sql/skipper-campaign-validation-inventory.sql"), "utf8"));
});

test("review preview includes exactly eleven table creates, four alters, two indexes, each schema-qualified", () => {
  const sql = plan.previewSql(plan.STAGES.map(s => s.id).reverse());
  const statements = sql.replace(/^\s*--.*$/gm, "").split(";").map(x => x.trim()).filter(Boolean);
  assert.equal(statements.length, 17);
  assert.equal(statements.filter(s => /^CREATE TABLE /.test(s)).length, 11);
  assert.equal(statements.filter(s => /^ALTER TABLE /.test(s)).length, 4);
  assert.equal(statements.filter(s => /^CREATE INDEX /.test(s)).length, 2);
  assert.ok(statements.every(s => /^(?:CREATE TABLE |ALTER TABLE |CREATE INDEX [a-z_]+\s+ON\s+)`skipper_validation`\.\`skipper_[a-z_]+\`/.test(s)), sql);
  assert.doesNotMatch(sql, /IF NOT EXISTS|USE\s+|\bINSERT\s+INTO\b|\bDROP\s+TABLE\b/i);
  let from = -1;
  for (const stage of plan.STAGES) {
    const i = sql.indexOf("-- Stage: " + stage.id + " ");
    assert.ok(i > from);
    from = i;
  }
});

test("single stage preview never contains another stage's mutation", () => {
  const sql = plan.previewSql(["reply-queue"]);
  assert.match(sql, /CREATE TABLE `skipper_validation`\.\`skipper_campaign_reply_queue\`/);
  assert.doesNotMatch(sql, /CREATE TABLE `skipper_validation`\.\`skipper_campaign_scopes\`/);
});

for (const ids of [[], ["scope", "scope"], ["all"], ["hero-market"], ["--execute"], ["scope; DROP TABLE"]]) {
  test("invalid selection is rejected: " + JSON.stringify(ids), () => {
    assert.throws(() => plan.previewSql(ids), /EXPLICIT_UNIQUE_STAGE_IDS_REQUIRED/);
  });
}

test("modified source digest blocks preview and manifest", (t) => {
  const original = fs.readFileSync;
  t.mock.method(fs, "readFileSync", (filename, ...args) => {
    const result = original(filename, ...args);
    return String(filename).endsWith("skipper-campaign-scope-v3-fresh-staged.sql") ? result + "\n-- changed" : result;
  });
  assert.throws(() => plan.previewSql(["scope"]), /STAGED_SQL_DIGEST_MISMATCH/);
  assert.throws(() => plan.main(["--manifest"]), /STAGED_SQL_DIGEST_MISMATCH/);
});

test("CLI cannot execute, change database target, or emit any DDL by default", () => {
  for (const args of [[], ["--execute"], ["--preview"], ["--preview", "scope", "--schema", "hero-market"]]) {
    const r = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
    assert.notEqual(r.status, 0);
    assert.equal(r.stdout, "");
  }
});

test("CLI inventory emits only the reviewed metadata SQL", () => {
  const r = spawnSync(process.execPath, [script, "--inventory"], { encoding: "utf8" });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, plan.inventorySql());
});

test("fresh scope preview admits V2 NULL and V3 explicit bits, not a mislabeled grant", () => {
  const ddl = plan.previewSql(["scope"]);
  assert.match(ddl, /specialistConsultationEnabled TINYINT NULL DEFAULT NULL/);
  assert.match(ddl, /fingerprintVersion = 2 AND specialistConsultationEnabled IS NULL/);
  assert.match(ddl, /fingerprintVersion = 3\s+AND specialistConsultationEnabled IS NOT NULL\s+AND specialistConsultationEnabled IN \(0, 1\)/);
  assert.doesNotMatch(ddl, /ALTER TABLE/);
});
