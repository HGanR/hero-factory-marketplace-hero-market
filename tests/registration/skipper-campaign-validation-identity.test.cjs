const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const root = path.resolve(
  __dirname,
  "../../src/lib/executive-agent"
);

function load(name, dependencies = {}) {
  const source = fs.readFileSync(
    path.join(root, name + ".ts"),
    "utf8"
  );

  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      strict: true
    }
  }).outputText;

  const sandbox = {
    exports: {},
    URL,
    Error,
    require(name) {
      if (!Object.hasOwn(dependencies, name)) {
        throw new Error("Unexpected dependency");
      }

      return dependencies[name];
    }
  };

  vm.runInNewContext(compiled, sandbox);

  return sandbox.exports;
}

const config = load(
  "skipper-campaign-validation-config"
);

const {
  verifyCampaignDatabaseIdentity: verify,
  CAMPAIGN_IDENTITY_QUERY,
  CAMPAIGN_TLS_QUERY
} = load(
  "skipper-campaign-validation-identity",
  {
    "./skipper-campaign-validation-config": config
  }
);

const account = config.CAMPAIGN_VALIDATION_ACCOUNT;

const identity = [{
  db: "skipper_validation",
  account
}];

const tls = [{
  Variable_name: "Ssl_cipher",
  Value: "TLS_AES_256_GCM_SHA384"
}];

function rejected(identityRows, tlsRows) {
  assert.throws(
    () => verify(identityRows, tlsRows),
    {
      message: "SKIPPER campaign database identity rejected."
    }
  );
}

test("accepts exact authenticated identity", () => {
  const result = verify(identity, tls);

  assert.equal(result.database, "skipper_validation");
  assert.equal(result.account, account);
  assert.equal(result.tlsVerified, true);
});

test("verified identity is immutable", () => {
  assert.equal(
    Object.isFrozen(verify(identity, tls)),
    true
  );
});

test("identity query checks authenticated account", () => {
  assert.equal(
    CAMPAIGN_IDENTITY_QUERY,
    "SELECT DATABASE() AS db, CURRENT_USER() AS account"
  );
});

test("TLS query checks active session cipher", () => {
  assert.equal(
    CAMPAIGN_TLS_QUERY,
    "SHOW SESSION STATUS LIKE 'Ssl_cipher'"
  );
});

test("accepts TLS 1.2 cipher evidence", () => {
  assert.equal(
    verify(identity, [{
      Variable_name: "Ssl_cipher",
      Value: "ECDHE-RSA-AES256-GCM-SHA384"
    }]).tlsVerified,
    true
  );
});

test("does not mutate supplied evidence", () => {
  const frozenIdentity = Object.freeze([
    Object.freeze({ ...identity[0] })
  ]);

  const frozenTls = Object.freeze([
    Object.freeze({ ...tls[0] })
  ]);

  verify(frozenIdentity, frozenTls);

  assert.deepEqual(frozenIdentity, identity);
  assert.deepEqual(frozenTls, tls);
});

const identityCases = [
  ["undefined identity", undefined],
  ["null identity", null],
  ["non-array identity", identity[0]],
  ["empty identity", []],
  ["duplicate identity rows", [identity[0], identity[0]]],
  ["null identity row", [null]],
  ["primitive identity row", ["identity"]],
  ["array identity row", [[]]],
  ["missing database", [{ account }]],
  ["missing account", [{ db: "skipper_validation" }]],
  ["null database", [{ ...identity[0], db: null }]],
  ["null account", [{ ...identity[0], account: null }]],
  ["production database", [{
    ...identity[0], db: "hero-market"
  }]],
  ["uppercase database", [{
    ...identity[0], db: "SKIPPER_VALIDATION"
  }]],
  ["database trailing whitespace", [{
    ...identity[0], db: "skipper_validation "
  }]],
  ["administrative account", [{
    ...identity[0], account: "root@%"
  }]],
  ["workforce account", [{
    ...identity[0],
    account: "3NgLFcqZxAxMK2Q.skipper_wf2@%"
  }]],
  ["previous campaign account", [{
    ...identity[0],
    account: "3NgLFcqZxAxMK2Q.skipper_app@%"
  }]],
  ["incorrect account host", [{
    ...identity[0], account: account.replace("@%", "@localhost")
  }]],
  ["account without host", [{
    ...identity[0], account: account.replace("@%", "")
  }]],
  ["account trailing whitespace", [{
    ...identity[0], account: account + " "
  }]],
  ["inherited identity properties", [
    Object.create(identity[0])
  ]]
];

for (const [name, rows] of identityCases) {
  test(`rejects ${name}`, () => rejected(rows, tls));
}

const tlsCases = [
  ["undefined TLS evidence", undefined],
  ["null TLS evidence", null],
  ["non-array TLS evidence", tls[0]],
  ["empty TLS evidence", []],
  ["duplicate TLS rows", [tls[0], tls[0]]],
  ["null TLS row", [null]],
  ["primitive TLS row", ["cipher"]],
  ["array TLS row", [[]]],
  ["missing TLS variable", [{
    Value: tls[0].Value
  }]],
  ["incorrect TLS variable", [{
    ...tls[0], Variable_name: "Ssl_version"
  }]],
  ["missing cipher", [{
    Variable_name: "Ssl_cipher"
  }]],
  ["empty cipher", [{
    ...tls[0], Value: ""
  }]],
  ["null cipher", [{
    ...tls[0], Value: null
  }]],
  ["numeric cipher", [{
    ...tls[0], Value: 123
  }]],
  ["whitespace cipher", [{
    ...tls[0], Value: " "
  }]],
  ["oversized cipher", [{
    ...tls[0], Value: "A".repeat(129)
  }]],
  ["cipher with whitespace", [{
    ...tls[0], Value: "TLS AES"
  }]],
  ["cipher with control character", [{
    ...tls[0], Value: "TLS\nAES"
  }]],
  ["cipher with unexpected punctuation", [{
    ...tls[0], Value: "TLS;AES"
  }]],
  ["inherited TLS properties", [
    Object.create(tls[0])
  ]]
];

for (const [name, rows] of tlsCases) {
  test(`rejects ${name}`, () => rejected(identity, rows));
}

// Strict TLS cipher character boundary enforcement.
for (const [name, suffix] of [
  ["trailing newline", "\n"],
  ["trailing carriage return", "\r"],
  ["trailing CRLF", "\r\n"],
  ["trailing Unicode line separator", "\u2028"],
  ["trailing Unicode paragraph separator", "\u2029"],
  ["trailing null character", "\0"],
  ["trailing DEL character", "\x7f"],
  ["trailing zero-width space", "\u200b"]
]) {
  test(`rejects TLS cipher with ${name}`, () => {
    rejected(identity, [{
      ...tls[0],
      Value: tls[0].Value + suffix
    }]);
  });
}
