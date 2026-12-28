const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync(
  path.resolve(
    __dirname,
    "../../src/lib/executive-agent/skipper-campaign-validation-config.ts"
  ),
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
  Error
};

vm.runInNewContext(compiled, sandbox);

const {
  resolveCampaignValidationConfig: resolve,
  CAMPAIGN_VALIDATION_MODE_ENV: MODE,
  CAMPAIGN_VALIDATION_DATABASE_ENV: DB,
  CAMPAIGN_VALIDATION_HOST: HOST,
  CAMPAIGN_VALIDATION_USER: USER
} = sandbox.exports;

const password = "synthetic-test-password";

const valid =
  `mysql://${USER}:${password}@${HOST}:4000/skipper_validation`;

const baseline = {
  [MODE]: "true",
  [DB]: valid,
  VERCEL_ENV: "preview"
};

function rejected(overrides) {
  assert.throws(
    () => resolve({ ...baseline, ...overrides }),
    error => {
      assert.equal(
        error.message,
        "SKIPPER campaign validation configuration rejected."
      );

      assert.equal(
        error.message.includes(password),
        false
      );

      return true;
    }
  );
}

test("accepts isolated preview configuration", () => {
  const result = resolve(baseline);

  assert.equal(result.host, HOST);
  assert.equal(result.port, 4000);
  assert.equal(result.user, USER);
  assert.equal(result.password, password);
  assert.equal(result.database, "skipper_validation");
  assert.equal(result.ssl.rejectUnauthorized, true);
  assert.equal(result.ssl.verifyIdentity, true);
  assert.equal(result.connectTimeout, 5000);
  assert.equal(result.multipleStatements, false);
});

test("accepts isolated development configuration", () => {
  assert.equal(
    resolve({
      ...baseline,
      VERCEL_ENV: "development"
    }).database,
    "skipper_validation"
  );
});

test("accepts local configuration without Vercel environment", () => {
  assert.equal(
    resolve({
      ...baseline,
      VERCEL_ENV: undefined
    }).database,
    "skipper_validation"
  );
});

test("accepts encoded password characters", () => {
  const secret = "synthetic:@/%#?password";

  const result = resolve({
    ...baseline,
    [DB]: valid.replace(
      password,
      encodeURIComponent(secret)
    )
  });

  assert.equal(result.password, secret);
});

const cases = [
  ["missing validation mode", { [MODE]: undefined }],
  ["disabled validation mode", { [MODE]: "false" }],
  ["noncanonical validation mode", { [MODE]: "TRUE" }],
  ["production environment", { VERCEL_ENV: "production" }],
  ["unknown environment", { VERCEL_ENV: "staging" }],
  ["empty environment", { VERCEL_ENV: "" }],
  ["missing validation URL", { [DB]: undefined }],
  ["empty validation URL", { [DB]: "" }],
  ["oversized URL", { [DB]: "x".repeat(8193) }],
  ["leading whitespace", { [DB]: " " + valid }],
  ["trailing whitespace", { [DB]: valid + " " }],
  ["embedded whitespace", {
    [DB]: valid.replace(password, "test password")
  }],
  ["malformed URL", { [DB]: "invalid-url" }],
  ["incorrect protocol", {
    [DB]: valid.replace("mysql:", "https:")
  }],
  ["incorrect host", {
    [DB]: valid.replace(HOST, "example.invalid")
  }],
  ["lookalike host", {
    [DB]: valid.replace(HOST, HOST + ".example.invalid")
  }],
  ["incorrect port", {
    [DB]: valid.replace(":4000/", ":3306/")
  }],
  ["missing explicit port", {
    [DB]: valid.replace(":4000/", "/")
  }],
  ["production schema", {
    [DB]: valid.replace("skipper_validation", "hero-market")
  }],
  ["incorrect schema capitalization", {
    [DB]: valid.replace("skipper_validation", "SKIPPER_VALIDATION")
  }],
  ["missing schema", {
    [DB]: valid.replace("/skipper_validation", "")
  }],
  ["additional schema path", {
    [DB]: valid + "/extra"
  }],
  ["query parameters", {
    [DB]: valid + "?ssl=false"
  }],
  ["URL fragment", {
    [DB]: valid + "#fragment"
  }],
  ["administrative account", {
    [DB]: valid.replace(USER, "root")
  }],
  ["workforce account", {
    [DB]: valid.replace(USER, "3NgLFcqZxAxMK2Q.skipper_wf2")
  }],
  ["previous campaign account", {
    [DB]: valid.replace(USER, "3NgLFcqZxAxMK2Q.skipper_app")
  }],
  ["missing password", {
    [DB]: valid.replace(":" + password, "")
  }],
  ["malformed password encoding", {
    [DB]: valid.replace(password, "%ZZ")
  }],
  ["encoded control character", {
    [DB]: valid.replace(password, "test%00password")
  }],
  ["encoded newline", {
    [DB]: valid.replace(password, "test%0Apassword")
  }],
  ["identical general database URL", {
    DATABASE_URL: valid
  }],
  ["same general database account", {
    DATABASE_URL: valid.replace(password, "different-password")
  }],
  ["same general account with different schema", {
    DATABASE_URL: valid.replace("skipper_validation", "hero-market")
  }],
  ["malformed general database URL", {
    DATABASE_URL: "invalid-url"
  }],
  ["general database fallback prohibited", {
    [DB]: undefined,
    DATABASE_URL: valid
  }]
];

for (const [name, overrides] of cases) {
  test(`rejects ${name}`, () => rejected(overrides));
}

test("accepts distinct general database account", () => {
  const result = resolve({
    ...baseline,
    DATABASE_URL: valid
      .replace(USER, "separate-platform-account")
      .replace("skipper_validation", "hero-market")
  });

  assert.equal(result.user, USER);
  assert.equal(result.database, "skipper_validation");
});

test("does not mutate supplied environment", () => {
  const environment = Object.freeze({ ...baseline });

  resolve(environment);

  assert.deepEqual(environment, baseline);
});

// Strict raw URL boundary enforcement.
for (const [name, value] of [
  ["empty query delimiter", valid + "?"],
  ["empty fragment delimiter", valid + "#"],
  ["empty query and fragment", valid + "?#"],
  ["raw null character", valid.replace(password, "test\0password")],
  ["raw control character", valid.replace(password, "test\x01password")],
  ["raw DEL character", valid.replace(password, "test\x7fpassword")]
]) {
  test(`rejects ${name}`, () => rejected({ [DB]: value }));
}

test("accepts encoded query delimiter in password", () => {
  const result = resolve({
    ...baseline,
    [DB]: valid.replace(password, "synthetic%3Fpassword")
  });

  assert.equal(result.password, "synthetic?password");
});

test("accepts encoded fragment delimiter in password", () => {
  const result = resolve({
    ...baseline,
    [DB]: valid.replace(password, "synthetic%23password")
  });

  assert.equal(result.password, "synthetic#password");
});
