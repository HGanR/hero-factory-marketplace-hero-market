const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");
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
    process: { env: {} },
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
  captureCampaignDatabaseBinding: capture,
  campaignDatabaseBindingIsCurrent: current
} = load(
  "skipper-campaign-database-binding",
  {
    "node:crypto": crypto,
    "./skipper-campaign-validation-config": config
  }
);

const MODE = config.CAMPAIGN_VALIDATION_MODE_ENV;
const DB = config.CAMPAIGN_VALIDATION_DATABASE_ENV;

const validUrl =
  `mysql://${config.CAMPAIGN_VALIDATION_USER}:` +
  `synthetic-password@${config.CAMPAIGN_VALIDATION_HOST}` +
  ":4000/skipper_validation";

const validation = Object.freeze({
  [MODE]: "true",
  [DB]: validUrl,
  VERCEL_ENV: "preview",
  NODE_ENV: "production"
});

const legacy = Object.freeze({
  DATABASE_URL:
    "mysql://legacy:synthetic@example.invalid/legacy",
  DATABASE_SSL: "true",
  VERCEL_ENV: "production",
  NODE_ENV: "production"
});

test("validation binding is a SHA-256 fingerprint", () => {
  assert.match(capture(validation), /^[a-f0-9]{64}$/);
});

test("legacy binding is a SHA-256 fingerprint", () => {
  assert.match(capture(legacy), /^[a-f0-9]{64}$/);
});

test("identical validation configuration is deterministic", () => {
  assert.equal(capture(validation), capture({ ...validation }));
});

test("identical legacy configuration is deterministic", () => {
  assert.equal(capture(legacy), capture({ ...legacy }));
});

test("validation and legacy bindings are distinct", () => {
  assert.notEqual(capture(validation), capture(legacy));
});

test("unchanged validation binding remains current", () => {
  assert.equal(current(capture(validation), validation), true);
});

test("unchanged legacy binding remains current", () => {
  assert.equal(current(capture(legacy), legacy), true);
});

test("fingerprint does not return raw credentials", () => {
  const fingerprint = capture(validation);

  assert.equal(fingerprint.includes("synthetic-password"), false);
  assert.equal(fingerprint.includes(validUrl), false);
});

test("unrelated environment variables do not change binding", () => {
  assert.equal(
    capture(validation),
    capture({ ...validation, UNRELATED: "changed" })
  );
});

test("environment property order does not change binding", () => {
  const reversed = Object.fromEntries(
    Object.entries(validation).reverse()
  );

  assert.equal(capture(validation), capture(reversed));
});

test("capture does not mutate frozen environment", () => {
  const original = JSON.stringify(validation);

  capture(validation);

  assert.equal(JSON.stringify(validation), original);
});

const substitutions = [
  ["validation password", {
    [DB]: validUrl.replace(
      "synthetic-password",
      "replacement-password"
    )
  }],
  ["validation host", {
    [DB]: validUrl.replace(
      config.CAMPAIGN_VALIDATION_HOST,
      "example.invalid"
    )
  }],
  ["validation schema", {
    [DB]: validUrl.replace(
      "skipper_validation",
      "hero-market"
    )
  }],
  ["validation account", {
    [DB]: validUrl.replace(
      config.CAMPAIGN_VALIDATION_USER,
      "root"
    )
  }],
  ["validation port", {
    [DB]: validUrl.replace(":4000/", ":3306/")
  }],
  ["validation mode disabled", {
    [MODE]: "false"
  }],
  ["validation mode removed", {
    [MODE]: undefined
  }],
  ["validation URL removed", {
    [DB]: undefined
  }],
  ["both validation variables removed", {
    [MODE]: undefined,
    [DB]: undefined
  }],
  ["production deployment environment", {
    VERCEL_ENV: "production"
  }],
  ["development deployment environment", {
    VERCEL_ENV: "development"
  }],
  ["deployment environment removed", {
    VERCEL_ENV: undefined
  }],
  ["Node environment changed", {
    NODE_ENV: "development"
  }],
  ["general database introduced", {
    DATABASE_URL:
      "mysql://legacy:test@example.invalid/legacy"
  }],
  ["general database duplicates validation", {
    DATABASE_URL: validUrl
  }],
  ["database SSL environment changed", {
    DATABASE_SSL: "false"
  }]
];

for (const [name, overrides] of substitutions) {
  test(`rejects binding after ${name} substitution`, () => {
    assert.equal(
      current(capture(validation), {
        ...validation,
        ...overrides
      }),
      false
    );
  });
}

for (const key of [
  "DATABASE_URL",
  "DATABASE_SSL",
  "VERCEL_ENV",
  "NODE_ENV"
]) {
  test(`legacy binding detects ${key} change`, () => {
    assert.equal(
      current(capture(legacy), {
        ...legacy,
        [key]: "substituted"
      }),
      false
    );
  });
}

for (const [name, value] of [
  ["undefined", undefined],
  ["null", null],
  ["empty", ""],
  ["short", "abc"],
  ["oversized", "a".repeat(65)],
  ["uppercase", "A".repeat(64)],
  ["nonhexadecimal", "z".repeat(64)],
  ["numeric", 123],
  ["object", {}]
]) {
  test(`rejects ${name} fingerprint`, () => {
    assert.equal(current(value, validation), false);
  });
}

for (const [name, overrides] of [
  ["disabled validation", { [MODE]: "false" }],
  ["missing validation credentials", { [DB]: undefined }],
  ["production validation", { VERCEL_ENV: "production" }],
  ["general credential fallback", {
    [DB]: undefined,
    DATABASE_URL: legacy.DATABASE_URL
  }]
]) {
  test(`capture rejects ${name}`, () => {
    assert.throws(
      () => capture({ ...validation, ...overrides }),
      {
        message:
          "SKIPPER campaign validation configuration rejected."
      }
    );
  });
}

test("legacy binding cannot authorize validation configuration", () => {
  assert.equal(current(capture(legacy), validation), false);
});

test("validation binding cannot authorize legacy configuration", () => {
  assert.equal(current(capture(validation), legacy), false);
});
