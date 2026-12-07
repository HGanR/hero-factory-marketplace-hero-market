import { test } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";

process.env.JWT_SECRET = "synthetic-ci-only-financial-test-signing-key";
const { privateVaultOwner } = require("../../src/lib/accounting/private-vault-owner") as typeof import("../../src/lib/accounting/private-vault-owner");
const sign = (payload: object) => jwt.sign(payload, process.env.JWT_SECRET!);
test("strict member identity and account switching", () => {
  assert.equal(privateVaultOwner(sign({userId:101})),101);
  assert.equal(privateVaultOwner(sign({userId:"202"})),202);
  for (const userId of ["101abc", "101.5", 101.5, 0, -1, "9007199254740992"]) assert.equal(privateVaultOwner(sign({userId})),null);
  assert.equal(privateVaultOwner(""),null);
  assert.equal(privateVaultOwner(sign({userId:101,exp:1})),null);
  assert.equal(privateVaultOwner(jwt.sign({userId:101},"different-test-key")),null);
});
test("missing signing configuration fails closed", () => {
  const token = sign({userId:101});
  const previous = process.env.JWT_SECRET;
  try { delete process.env.JWT_SECRET; assert.equal(privateVaultOwner(token),null); }
  finally { process.env.JWT_SECRET = previous; }
});
