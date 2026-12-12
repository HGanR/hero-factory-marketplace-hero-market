import { test } from "node:test";
import { strict as assert } from "node:assert";
import { extractStatementCsv } from "./statement-csv";
import { reconcileStatement } from "./statement-reconciliation";
import { validateAllocations } from "./entity-allocations";

const source = { documentId: "synthetic-statement", accountId: "account-1", currency: "USD" };
const mapping = { date: "Date", description: "Description", amount: "Amount", positiveMeans: "deposit" as const };
test("extracts actual signed amounts and reconciles known balances", () => {
  const result = extractStatementCsv('Date,Description,Amount\n2026-01-01,"Client, A",1000.25\n2026-01-02,Equipment,-250.10', source, mapping);
  assert.equal(result.review.length, 0);
  assert.deepEqual(result.records.map(r => [r.direction, r.amountCents]), [["deposit",100025],["withdrawal",25010]]);
  assert.equal(result.records[0].description, "Client, A");
  const period = { accountId: source.accountId, currency: source.currency, openingBalanceCents: 50000, closingBalanceCents: 125015 };
  assert.equal(reconcileStatement(period, result.records).reconciled, true);
  assert.equal(reconcileStatement(period, [...result.records, result.records[0]]).reconciled, false);
  assert.deepEqual(validateAllocations(result.records[0], [
    {entityId:"entity-a",amountCents:60000,classification:"income",confirmed:true},
    {entityId:"entity-b",amountCents:40025,classification:"income",confirmed:true}
  ]), []);
});
test("unreadable values are never replaced with fabricated amounts", () => {
  const result = extractStatementCsv("Date,Description,Amount\n2026-01-01,Unreadable,?\n2026-02-30,Invalid date,100\n2026-01-03,Valid,-10.01", source, mapping);
  assert.equal(result.review.length, 2);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].amountCents, 1001);
  assert.equal(result.records[0].sourceRow, "4");
});
test("ambiguous headers and malformed CSV fail explicitly", () => {
  assert.throws(() => extractStatementCsv("Date,Description,Amount,Amount", source, mapping));
  assert.throws(() => extractStatementCsv('Date,Description,Amount\n2026-01-01,"broken,100', source, mapping));
});
