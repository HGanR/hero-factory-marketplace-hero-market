const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync(
  path.resolve(
    __dirname,
    "../../src/lib/executive-agent/" +
    "skipper-database-integer.ts"
  ),
  "utf8"
);

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022
  }
}).outputText;

const mod = { exports: {} };

vm.runInNewContext(compiled, {
  module: mod,
  exports: mod.exports,
  require(name) {
    if (name === "server-only") return {};
    throw new Error("Unexpected import: " + name);
  }
});

const parse =
  mod.exports.parseSkipperDatabaseInteger;

test("canonical integer numbers are accepted", () => {
  for (const value of [
    0, 1, 2147483647,
    Number.MAX_SAFE_INTEGER
  ]) {
    assert.equal(parse(value), value);
  }
});

test("canonical decimal strings are accepted", () => {
  for (const value of [
    "0", "1", "2147483647",
    "9007199254740991"
  ]) {
    assert.equal(parse(value), Number(value));
  }
});

test("boolean and absent database values are rejected", () => {
  for (const value of [
    true, false, null, undefined
  ]) {
    assert.ok(Number.isNaN(parse(value)));
  }
});

test("noncanonical numeric strings are rejected", () => {
  for (const value of [
    "", " ", " 1", "1 ", "01",
    "+1", "-1", "1.0", "1e3",
    "0x10", "0b10", "1\n",
    "1\r", "1\r\n", "1\u2028",
    "1\u2029", "１２３"
  ]) {
    assert.ok(
      Number.isNaN(parse(value)),
      JSON.stringify(value)
    );
  }
});

test("unsafe and fractional numeric evidence is rejected", () => {
  for (const value of [
    -1, -0, 0.5, 1.5,
    NaN, Infinity, -Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    "9007199254740992",
    "999999999999999999999"
  ]) {
    assert.ok(Number.isNaN(parse(value)));
  }
});

test("objects cannot coerce themselves into authorization evidence", () => {
  let invoked = false;

  const hostile = {
    valueOf() {
      invoked = true;
      return 1;
    },
    toString() {
      invoked = true;
      return "1";
    }
  };

  for (const value of [
    hostile, [], [1], {},
    new Number(1), 1n,
    Symbol("1")
  ]) {
    assert.ok(Number.isNaN(parse(value)));
  }

  assert.equal(invoked, false);
});
