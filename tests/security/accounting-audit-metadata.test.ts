import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeAccountingAuditMetadata } from "../../src/lib/accounting/pre-accounting/server/audit-metadata.ts";

test("retains only recognized operational metadata", () => {
  assert.deepEqual(sanitizeAccountingAuditMetadata({
    taxYear: 2026, quarterLabel: "Q4", handoffPercent: 85, status: "resolved",
    accountNumber: "SYNTHETIC-ACCOUNT", ssn: "SYNTHETIC-SSN",
    document: { content: "SYNTHETIC-DOCUMENT" }, description: "SYNTHETIC-TRANSACTION"
  }), { quarterLabel: "Q4", status: "resolved", taxYear: 2026, handoffPercent: 85 });
});
test("rejects sensitive values disguised as operational fields", () => {
  assert.equal(sanitizeAccountingAuditMetadata({
    taxYear: 999999999, quarterLabel: "SYNTHETIC-ACCOUNT", status: "SYNTHETIC-SSN",
    handoffPercent: Infinity, reviewerStatus: { secret: "synthetic" }
  }), null);
  assert.equal(sanitizeAccountingAuditMetadata(), null);
});
