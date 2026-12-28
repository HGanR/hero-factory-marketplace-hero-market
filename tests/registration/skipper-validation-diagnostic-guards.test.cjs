"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const root = path.resolve(
  __dirname,
  "../../src/lib/executive-agent"
);

function load(name) {
  const source = fs.readFileSync(
    path.join(root, name + ".ts"),
    "utf8"
  );

  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      strict: true,
      esModuleInterop: true
    },
    reportDiagnostics: true
  });

  assert.equal(
    (compiled.diagnostics || []).filter(
      d => d.category === ts.DiagnosticCategory.Error
    ).length,
    0
  );

  const mod = { exports: {} };

  new Function(
    "require",
    "module",
    "exports",
    compiled.outputText
  )(
    dependency => {
      if (dependency === "server-only") return {};
      if (dependency === "node:crypto")
        return require(dependency);

      throw new Error("Unexpected dependency");
    },
    mod,
    mod.exports
  );

  return mod.exports;
}

const resolve = load(
  "skipper-general-validation-config"
).resolveGeneralValidationConfig;

const verify = load(
  "skipper-general-validation-identity"
).verifyGeneralValidationIdentity;

const authorize = load(
  "skipper-validation-diagnostic-authorization"
).authorizeValidationDiagnostic;

const account = "3NgLFcqZxAxMK2Q.skipper_app@%";

const secret = "a1".repeat(32);

const header = "Bearer " + secret;

const url =
  "mysql://3NgLFcqZxAxMK2Q.skipper_app:" +
  "synthetic-password@" +
  "gateway01.us-east-1.prod.aws.tidbcloud.com" +
  ":4000/skipper_validation";

const env = {
  VERCEL_ENV: "preview",
  SKIPPER_CAMPAIGN_VALIDATION_MODE: "true",
  SKIPPER_VALIDATION_DIAGNOSTICS_ENABLED: "true",
  SKIPPER_VALIDATION_DIAGNOSTIC_SECRET: secret,
  DATABASE_URL: url
};

const identity = [{
  db: "skipper_validation",
  account
}];

const tls = [{
  Variable_name: "Ssl_cipher",
  Value: "TLS_AES_128_GCM_SHA256"
}];

test("configuration accepts exact isolated database", () => {
  const result = resolve(env);

  assert.equal(result.database, "skipper_validation");
  assert.equal(result.user, account.slice(0, -2));
  assert.equal(result.port, 4000);
  assert.equal(result.ssl.rejectUnauthorized, true);
  assert.equal(result.ssl.verifyIdentity, true);
  assert.equal(result.multipleStatements, false);
});

const configCases = [
  ["production", { VERCEL_ENV: "production" }],
  ["development", { VERCEL_ENV: "development" }],
  ["missing environment", { VERCEL_ENV: undefined }],
  ["disabled mode", {
    SKIPPER_CAMPAIGN_VALIDATION_MODE: "false"
  }],
  ["missing mode", {
    SKIPPER_CAMPAIGN_VALIDATION_MODE: undefined
  }],
  ["missing URL", { DATABASE_URL: undefined }],
  ["production database", {
    DATABASE_URL: url.replace(
      "/skipper_validation", "/hero-market"
    )
  }],
  ["incorrect gateway", {
    DATABASE_URL: url.replace("gateway01", "gateway02")
  }],
  ["incorrect port", {
    DATABASE_URL: url.replace(":4000/", ":3306/")
  }],
  ["campaign account", {
    DATABASE_URL: url.replace(
      "skipper_app", "skipper_camp_v1"
    )
  }],
  ["workforce account", {
    DATABASE_URL: url.replace(
      "skipper_app", "skipper_wf2"
    )
  }],
  ["query override", {
    DATABASE_URL: url + "?ssl=false"
  }],
  ["fragment", { DATABASE_URL: url + "#override" }],
  ["wrong protocol", {
    DATABASE_URL: url.replace("mysql:", "http:")
  }],
  ["empty password", {
    DATABASE_URL: url.replace("synthetic-password", "")
  }],
  ["trailing whitespace", { DATABASE_URL: url + " " }],
  ["encoded control character", {
    DATABASE_URL: url.replace(
      "synthetic-password", "synthetic%0Apassword"
    )
  }],
  ["oversized URL", {
    DATABASE_URL: url + "a".repeat(8192)
  }]
];

for (const [name, override] of configCases) {
  test("configuration rejects " + name, () => {
    assert.throws(
      () => resolve({ ...env, ...override }),
      /^Error: General validation database unavailable\.$/
    );
  });
}

test("identity accepts exact authenticated TLS session", () => {
  const result = verify(identity, tls);

  assert.deepEqual(result, {
    database: "skipper_validation",
    account,
    tlsVerified: true
  });

  assert.equal(Object.isFrozen(result), true);
});

const identityCases = [
  ["production schema", [{
    ...identity[0], db: "hero-market"
  }], tls],
  ["campaign account", [{
    ...identity[0],
    account: account.replace(
      "skipper_app", "skipper_camp_v1"
    )
  }], tls],
  ["workforce account", [{
    ...identity[0],
    account: account.replace(
      "skipper_app", "skipper_wf2"
    )
  }], tls],
  ["root account", [{
    ...identity[0],
    account: account.replace("skipper_app", "root")
  }], tls],
  ["wrong account host", [{
    ...identity[0],
    account: account.replace("@%", "@localhost")
  }], tls],
  ["empty identity", [], tls],
  ["multiple identities", [...identity, ...identity], tls],
  ["null identity", [null], tls],
  ["missing database", [{ account }], tls],
  ["missing account", [{ db: "skipper_validation" }], tls],
  ["empty TLS response", identity, []],
  ["multiple TLS responses", identity, [...tls, ...tls]],
  ["incorrect TLS variable", identity, [{
    ...tls[0], Variable_name: "Other"
  }]],
  ["empty cipher", identity, [{ ...tls[0], Value: "" }]],
  ["null cipher", identity, [{ ...tls[0], Value: null }]],
  ["numeric cipher", identity, [{ ...tls[0], Value: 123 }]],
  ["oversized cipher", identity, [{
    ...tls[0], Value: "A".repeat(129)
  }]],
  ["malformed cipher", identity, [{
    ...tls[0], Value: "TLS invalid"
  }]],
  ["control character", identity, [{
    ...tls[0], Value: "TLS_AES\n"
  }]],
  ["inherited identity", [
    Object.create(identity[0])
  ], tls],
  ["inherited TLS fields", identity, [
    Object.create(tls[0])
  ]]
];

for (const [name, idRows, tlsRows] of identityCases) {
  test("identity rejects " + name, () => {
    assert.throws(
      () => verify(idRows, tlsRows),
      /^Error: General validation database identity rejected\.$/
    );
  });
}

test("authorization accepts exact preview token", () => {
  assert.equal(authorize(env, header), true);
});

const authCases = [
  ["production", { VERCEL_ENV: "production" }, header],
  ["development", { VERCEL_ENV: "development" }, header],
  ["missing environment", { VERCEL_ENV: undefined }, header],
  ["disabled validation", {
    SKIPPER_CAMPAIGN_VALIDATION_MODE: "false"
  }, header],
  ["missing validation", {
    SKIPPER_CAMPAIGN_VALIDATION_MODE: undefined
  }, header],
  ["disabled diagnostics", {
    SKIPPER_VALIDATION_DIAGNOSTICS_ENABLED: "false"
  }, header],
  ["missing diagnostics", {
    SKIPPER_VALIDATION_DIAGNOSTICS_ENABLED: undefined
  }, header],
  ["missing secret", {
    SKIPPER_VALIDATION_DIAGNOSTIC_SECRET: undefined
  }, header],
  ["empty secret", {
    SKIPPER_VALIDATION_DIAGNOSTIC_SECRET: ""
  }, header],
  ["short secret", {
    SKIPPER_VALIDATION_DIAGNOSTIC_SECRET: "a".repeat(63)
  }, header],
  ["oversized secret", {
    SKIPPER_VALIDATION_DIAGNOSTIC_SECRET: "a".repeat(65)
  }, header],
  ["malformed secret", {
    SKIPPER_VALIDATION_DIAGNOSTIC_SECRET: "z".repeat(64)
  }, header],
  ["missing authorization", {}, null],
  ["empty authorization", {}, ""],
  ["incorrect token", {}, "Bearer " + "b2".repeat(32)],
  ["incorrect scheme", {}, "Basic " + secret],
  ["missing scheme", {}, secret],
  ["incorrect scheme case", {}, "bearer " + secret],
  ["trailing whitespace", {}, header + " "],
  ["leading whitespace", {}, " " + header],
  ["malformed token", {}, "Bearer " + "z".repeat(64)],
  ["multiple tokens", {}, header + "," + header],
  ["control character", {}, header + "\n"]
];

for (const [name, override, supplied] of authCases) {
  test("authorization rejects " + name, () => {
    assert.equal(
      authorize({ ...env, ...override }, supplied),
      false
    );
  });
}
