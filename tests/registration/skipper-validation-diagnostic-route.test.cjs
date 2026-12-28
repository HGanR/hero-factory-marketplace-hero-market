"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const root = path.resolve(__dirname, "../..");

const secret = "a1".repeat(32);

const header = "Bearer " + secret;

const verifiedIdentity = Object.freeze({
  database: "skipper_validation",
  account: "3NgLFcqZxAxMK2Q.skipper_app@%",
  tlsVerified: true
});

function fixture(options = {}) {
  const events = [];

  const env = {
    VERCEL_ENV: "preview",
    SKIPPER_CAMPAIGN_VALIDATION_MODE: "true",
    SKIPPER_VALIDATION_DIAGNOSTICS_ENABLED: "true",
    SKIPPER_VALIDATION_DIAGNOSTIC_SECRET: secret,
    ...options.env
  };

  const cache = new Map();

  function load(relativePath) {
    if (cache.has(relativePath))
      return cache.get(relativePath).exports;

    const source = fs.readFileSync(
      path.join(root, relativePath),
      "utf8"
    );

    const compiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true
      }
    }).outputText;

    const mod = { exports: {} };

    cache.set(relativePath, mod);

    new Function(
      "require",
      "module",
      "exports",
      "process",
      compiled
    )(
      dependency => {
        if (dependency === "server-only")
          return {};

        if (dependency === "node:crypto")
          return require(dependency);

        if (dependency === "next/server") {
          return {
            NextResponse: {
              json(body, init) {
                return {
                  body,
                  status: init.status,
                  headers: new Headers(init.headers)
                };
              }
            }
          };
        }

        if (dependency.endsWith(
          "skipper-validation-diagnostic-authorization"
        )) {
          return load(
            "src/lib/executive-agent/" +
            "skipper-validation-diagnostic-authorization.ts"
          );
        }

        if (dependency.endsWith(
          "skipper-general-validation-connection"
        )) {
          return {
            async inspectGeneralValidationConnection(signal) {
              events.push("inspect");

              assert.ok(signal instanceof AbortSignal);

              if (options.inspect)
                return options.inspect(signal);

              return verifiedIdentity;
            }
          };
        }

        throw new Error(
          "Unexpected dependency: " + dependency
        );
      },
      mod,
      mod.exports,
      { env }
    );

    return mod.exports;
  }

  const route = load(
    "src/app/api/admin/executive-agent/" +
    "validation-diagnostics/route.ts"
  );

  function request(
    authorization = header,
    signal = new AbortController().signal
  ) {
    return {
      signal,
      headers: {
        get(name) {
          assert.equal(name, "authorization");
          return authorization;
        }
      }
    };
  }

  return { route, request, events };
}

function assertPrivate(response) {
  assert.equal(
    response.headers.get("cache-control"),
    "private, no-store, max-age=0"
  );

  assert.equal(
    response.headers.get("x-content-type-options"),
    "nosniff"
  );

  assert.equal(
    response.headers.get("referrer-policy"),
    "no-referrer"
  );
}

test("authorized preview returns verification booleans", async () => {
  const f = fixture();

  const response = await f.route.GET(f.request());

  assert.equal(response.status, 200);

  assert.deepEqual(response.body, {
    ok: true,
    diagnostic: "general-database-identity",
    databaseVerified: true,
    accountVerified: true,
    tlsVerified: true
  });

  assert.deepEqual(f.events, ["inspect"]);

  assertPrivate(response);
});

const deniedCases = [
  ["Production", { VERCEL_ENV: "production" }, header],
  ["Development", { VERCEL_ENV: "development" }, header],
  ["Missing environment", { VERCEL_ENV: undefined }, header],
  ["Validation disabled", {
    SKIPPER_CAMPAIGN_VALIDATION_MODE: "false"
  }, header],
  ["Validation absent", {
    SKIPPER_CAMPAIGN_VALIDATION_MODE: undefined
  }, header],
  ["Diagnostics disabled", {
    SKIPPER_VALIDATION_DIAGNOSTICS_ENABLED: "false"
  }, header],
  ["Diagnostics absent", {
    SKIPPER_VALIDATION_DIAGNOSTICS_ENABLED: undefined
  }, header],
  ["Missing secret", {
    SKIPPER_VALIDATION_DIAGNOSTIC_SECRET: undefined
  }, header],
  ["Malformed secret", {
    SKIPPER_VALIDATION_DIAGNOSTIC_SECRET: "invalid"
  }, header],
  ["Missing authorization", {}, null],
  ["Empty authorization", {}, ""],
  ["Incorrect secret", {}, "Bearer " + "b2".repeat(32)],
  ["Incorrect scheme", {}, "Basic " + secret],
  ["Malformed token", {}, "Bearer " + "z".repeat(64)],
  ["Trailing whitespace", {}, header + " "],
  ["Multiple tokens", {}, header + "," + header]
];

for (const [name, env, authorization] of deniedCases) {
  test(name + " cannot initiate database inspection", async () => {
    const f = fixture({ env });

    const response = await f.route.GET(
      f.request(authorization)
    );

    assert.equal(response.status, 404);

    assert.deepEqual(response.body, {
      error: "NOT_FOUND"
    });

    assert.deepEqual(f.events, []);

    assertPrivate(response);
  });
}

test("database failure returns sanitized response", async () => {
  const f = fixture({
    inspect: async () => {
      throw new Error(
        "mysql://synthetic-user:synthetic-password@host/db"
      );
    }
  });

  const response = await f.route.GET(f.request());

  assert.equal(response.status, 503);

  assert.deepEqual(response.body, {
    ok: false,
    error: "VALIDATION_UNAVAILABLE"
  });

  assert.deepEqual(f.events, ["inspect"]);

  assertPrivate(response);
});

test("pre-aborted request initiates no inspection", async () => {
  const controller = new AbortController();

  controller.abort();

  const f = fixture();

  const response = await f.route.GET(
    f.request(header, controller.signal)
  );

  assert.equal(response.status, 503);

  assert.deepEqual(f.events, []);

  assertPrivate(response);
});

test("aborted inspection cannot return success", async () => {
  const controller = new AbortController();

  const f = fixture({
    inspect: async signal => {
      assert.equal(signal, controller.signal);

      controller.abort();

      return verifiedIdentity;
    }
  });

  const response = await f.route.GET(
    f.request(header, controller.signal)
  );

  assert.equal(response.status, 503);

  assert.deepEqual(response.body, {
    ok: false,
    error: "VALIDATION_UNAVAILABLE"
  });

  assertPrivate(response);
});

test("successful response exposes no account or credentials", async () => {
  const f = fixture();

  const response = await f.route.GET(f.request());

  const serialized = JSON.stringify(response.body);

  assert.ok(!serialized.includes(secret));
  assert.ok(!serialized.includes("skipper_app"));
  assert.ok(!serialized.includes("skipper_validation"));
  assert.ok(!serialized.includes("mysql://"));
});

test("route exports no mutation handlers", () => {
  const f = fixture();

  assert.equal(typeof f.route.GET, "function");

  for (const method of [
    "POST", "PUT", "PATCH", "DELETE"
  ]) {
    assert.equal(f.route[method], undefined);
  }

  assert.equal(f.route.runtime, "nodejs");
  assert.equal(f.route.dynamic, "force-dynamic");
  assert.equal(f.route.maxDuration, 30);
});
