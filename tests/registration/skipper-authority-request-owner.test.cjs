const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync(
  path.resolve(
    __dirname,
    "../../src/lib/executive-agent/" +
    "skipper-authority-request-owner.ts"
  ),
  "utf8"
);

const mod = { exports: {} };

vm.runInNewContext(
  ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }).outputText,
  {
    module: mod,
    exports: mod.exports,
    AbortController
  }
);

const {
  createAuthorityRequestOwner
} = mod.exports;

test("new owner begins idle and unlocked", () => {
  const owner = createAuthorityRequestOwner();
  const state = owner.status();

  assert.equal(state.busy, false);
  assert.equal(state.operation, null);
  assert.equal(state.reconciliationRequired, false);
  assert.equal(state.disposed, false);
});

test("duplicate mutation is blocked synchronously", () => {
  const owner = createAuthorityRequestOwner();

  const first = owner.acquire("mutation");

  assert.ok(first);
  assert.equal(owner.acquire("mutation"), null);
  assert.equal(owner.owns(first), true);
  assert.equal(owner.status().busy, true);
});

test("duplicate refresh is blocked", () => {
  const owner = createAuthorityRequestOwner();

  assert.ok(owner.acquire("refresh"));
  assert.equal(owner.acquire("refresh"), null);
});

test("refresh cannot overlap mutation", () => {
  const owner = createAuthorityRequestOwner();

  assert.ok(owner.acquire("mutation"));
  assert.equal(owner.acquire("refresh"), null);
});

test("mutation cannot overlap refresh", () => {
  const owner = createAuthorityRequestOwner();

  assert.ok(owner.acquire("refresh"));
  assert.equal(owner.acquire("mutation"), null);
});

test("successful completion releases ownership", () => {
  const owner = createAuthorityRequestOwner();

  const first = owner.acquire("mutation");

  assert.equal(owner.finish(first), true);
  assert.equal(owner.owns(first), false);
  assert.equal(owner.status().busy, false);
  assert.equal(
    owner.status().reconciliationRequired,
    false
  );

  const second = owner.acquire("refresh");

  assert.ok(second);
  assert.equal(owner.owns(second), true);
});

test("obsolete lease cannot release current request", () => {
  const owner = createAuthorityRequestOwner();

  const first = owner.acquire("refresh");
  owner.finish(first);

  const second = owner.acquire("mutation");

  assert.equal(owner.finish(first), false);
  assert.equal(owner.owns(first), false);
  assert.equal(owner.owns(second), true);
  assert.equal(owner.status().busy, true);
});

test("forged lease cannot acquire ownership", () => {
  const owner = createAuthorityRequestOwner();

  const lease = owner.acquire("mutation");
  const forged = { ...lease };

  assert.equal(owner.owns(forged), false);
  assert.equal(owner.finish(forged), false);
  assert.equal(owner.markUncertain(forged), false);
  assert.equal(owner.owns(lease), true);
  assert.equal(Object.isFrozen(lease), true);
});

test("lease cannot cross controller boundaries", () => {
  const first = createAuthorityRequestOwner();
  const second = createAuthorityRequestOwner();

  const a = first.acquire("mutation");
  const b = second.acquire("mutation");

  assert.equal(first.owns(b), false);
  assert.equal(second.owns(a), false);
  assert.equal(first.finish(b), false);
  assert.equal(second.markUncertain(a), false);
});

test("uncertain mutation establishes persistent in-memory lock", () => {
  const owner = createAuthorityRequestOwner();

  const lease = owner.acquire("mutation");

  assert.equal(owner.markUncertain(lease), true);
  assert.equal(owner.finish(lease), true);

  assert.equal(
    owner.status().reconciliationRequired,
    true
  );

  assert.equal(owner.acquire("mutation"), null);

  const refresh = owner.acquire("refresh");

  assert.ok(refresh);
  assert.equal(owner.finish(refresh), true);

  assert.equal(owner.acquire("mutation"), null);
  assert.equal(
    owner.status().reconciliationRequired,
    true
  );
});

test("refresh cannot mark mutation uncertainty", () => {
  const owner = createAuthorityRequestOwner();

  const lease = owner.acquire("refresh");

  assert.equal(owner.markUncertain(lease), false);
  assert.equal(owner.finish(lease), true);
  assert.ok(owner.acquire("mutation"));
});

test("cancelled mutation aborts and locks further mutations", () => {
  const owner = createAuthorityRequestOwner();

  const lease = owner.acquire("mutation");

  owner.cancel();

  assert.equal(lease.signal.aborted, true);
  assert.equal(owner.owns(lease), false);
  assert.equal(owner.finish(lease), false);
  assert.equal(owner.status().busy, false);
  assert.equal(owner.acquire("mutation"), null);
  assert.ok(owner.acquire("refresh"));
});

test("cancelled refresh does not create mutation uncertainty", () => {
  const owner = createAuthorityRequestOwner();

  const lease = owner.acquire("refresh");

  owner.cancel();

  assert.equal(lease.signal.aborted, true);
  assert.equal(owner.owns(lease), false);
  assert.equal(
    owner.status().reconciliationRequired,
    false
  );

  assert.ok(owner.acquire("mutation"));
});

test("disposal permanently disables controller", () => {
  const owner = createAuthorityRequestOwner();

  const lease = owner.acquire("mutation");

  owner.dispose();
  owner.dispose();

  assert.equal(lease.signal.aborted, true);
  assert.equal(owner.status().disposed, true);
  assert.equal(owner.status().busy, false);
  assert.equal(
    owner.status().reconciliationRequired,
    true
  );

  assert.equal(owner.acquire("refresh"), null);
  assert.equal(owner.acquire("mutation"), null);
  assert.equal(owner.owns(lease), false);
  assert.equal(owner.finish(lease), false);
});

test("invalid operations cannot acquire request ownership", () => {
  const owner = createAuthorityRequestOwner();

  for (const operation of [
    undefined,
    null,
    false,
    {},
    [],
    "",
    "execute",
    "mutation\n"
  ]) {
    assert.equal(owner.acquire(operation), null);
  }

  assert.equal(owner.status().busy, false);
  assert.ok(owner.acquire("refresh"));
});
