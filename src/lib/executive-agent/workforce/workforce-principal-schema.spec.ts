import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

import {
  getTableConfig,
} from "drizzle-orm/mysql-core";

import {
  skipperWorkforcePrincipals,
} from "./workforce-principal-schema";

const table =
  getTableConfig(skipperWorkforcePrincipals);

const migration = readFileSync(
  "drizzle/skipper-workforce-principals-staged.sql",
  "utf8"
);

test("principal registry uses exact table name", () => {
  assert.equal(
    table.name,
    "skipper_workforce_principals"
  );
});

test("principal registry has exact column inventory", () => {
  assert.deepEqual(
    table.columns.map(column => column.name).sort(),
    [
      "principalId",
      "adminUserId",
      "environment",
      "status",
      "revision",
      "createdAt",
      "updatedAt",
    ].sort()
  );
});

test("principal UUID is primary key", () => {
  assert.equal(
    skipperWorkforcePrincipals.principalId.primary,
    true
  );
});

test("administrator account is mandatory", () => {
  assert.equal(
    skipperWorkforcePrincipals.adminUserId.notNull,
    true
  );
});

test("environment is mandatory", () => {
  assert.equal(
    skipperWorkforcePrincipals.environment.notNull,
    true
  );
});

test("environment restricted to validation", () => {
  assert.deepEqual(
    skipperWorkforcePrincipals.environment.enumValues,
    ["skipper_validation"]
  );
});

test("principal lifecycle states are restricted", () => {
  assert.deepEqual(
    skipperWorkforcePrincipals.status.enumValues,
    ["active", "suspended", "revoked"]
  );
});

test("new principals default to suspended", () => {
  assert.equal(
    skipperWorkforcePrincipals.status.default,
    "suspended"
  );
});

test("initial registry revision is one", () => {
  assert.equal(
    skipperWorkforcePrincipals.revision.default,
    1
  );
});

test("one principal per environment and account", () => {
  const unique = table.indexes.find(
    entry =>
      entry.config.name ===
      "skipper_wf_principal_account_unique"
  );

  assert.ok(unique);
  assert.equal(unique.config.unique, true);

  assert.deepEqual(
    unique.config.columns.map(
      column => "name" in column
        ? column.name
        : null
    ),
    ["environment", "adminUserId"]
  );
});

test("principal lifecycle index exists", () => {
  assert.ok(
    table.indexes.some(
      entry =>
        entry.config.name ===
        "skipper_wf_principal_status_idx"
    )
  );
});

test("migration targets isolated schema explicitly", () => {
  assert.match(
    migration,
    /`skipper_validation`\.`skipper_workforce_principals`/
  );
});

test("migration defaults principals to suspended", () => {
  assert.match(
    migration,
    /DEFAULT 'suspended'/
  );
});

test("migration uses binary identity collation", () => {
  assert.match(
    migration,
    /COLLATE=utf8mb4_bin/
  );
});

test("migration contains no data or privilege mutations", () => {
  const statements = migration
    .split("\n")
    .filter(line => !line.trim().startsWith("--"))
    .join("\n");

  assert.doesNotMatch(
    statements,
    /\b(INSERT\s+INTO|UPDATE\s+`|DELETE\s+FROM|GRANT|REVOKE|DROP|TRUNCATE|ALTER)\b/i
  );
});

test("migration contains one staged DDL statement", () => {
  const statements = migration
    .split("\n")
    .filter(line => !line.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map(statement => statement.trim())
    .filter(Boolean);

  assert.equal(statements.length, 1);

  assert.match(
    statements[0],
    /^CREATE TABLE IF NOT EXISTS/
  );
});
