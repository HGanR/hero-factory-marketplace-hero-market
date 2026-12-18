const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const origin = "https://example.test";

const valid = {
  expectedAuthorityGeneration: null,
  workflow: "registration_outreach",
  action: "grant",
  rationale: "Explicit executive authorization.",
  humanConfirmed: true,
  durationHours: 24
};

function fixture(options = {}) {
  const calls = [];
  const statusCalls = [];
  const mod = { exports: {} };

  class GovernanceError extends Error {
    constructor(code, httpStatus) {
      super(code);
      this.code = code;
      this.httpStatus = httpStatus;
    }
  }

  const source = fs.readFileSync(
    path.resolve(
      __dirname,
      "../../src/app/api/admin/executive-agent/" +
      "skipper/standing-authority/route.ts"
    ),
    "utf8"
  );

  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }).outputText;

  vm.runInNewContext(compiled, {
    module: mod,
    exports: mod.exports,
    TextDecoder,
    require(name) {
      if (name === "server-only") return {};


      if (
        name ===
        "@/lib/marketplace/skipper-request-body"
      ) {
        const bodySource = fs.readFileSync(
          path.resolve(
            __dirname,
            "../../src/lib/marketplace/" +
            "skipper-request-body.ts"
          ),
          "utf8"
        );

        const bodyCompiled = ts.transpileModule(
          bodySource,
          {
            compilerOptions: {
              module: ts.ModuleKind.CommonJS,
              target: ts.ScriptTarget.ES2022
            }
          }
        ).outputText;

        const bodyModule = { exports: {} };

        vm.runInNewContext(bodyCompiled, {
          module: bodyModule,
          exports: bodyModule.exports,
          TextDecoder,
          setTimeout,
          clearTimeout,
          require(dependency) {
            if (dependency === "server-only") {
              return {};
            }

            throw new Error(
              "Unexpected reader dependency: " +
              dependency
            );
          }
        });

        return bodyModule.exports;
      }

      if (name === "zod") return require("zod");

      if (name === "next/server") {
        return {
          NextResponse: {
            json(body, init) {
              return Response.json(body, init);
            }
          }
        };
      }

      if (
        name ===
        "@/lib/admin/get-executive-admin-user-id"
      ) {
        return {
          async getExecutiveAdminUserId() {
            if (options.authError) {
              throw new Error("Authentication unavailable");
            }

            return options.unauthorized ? null : 7;
          }
        };
      }

      if (
        name ===
        "@/lib/executive-agent/skipper-autonomous-governance"
      ) {
        return {
          SkipperGovernanceError: GovernanceError,

          async getSkipperStandingAuthorityStatus(
            adminUserId,
            signal
          ) {
            statusCalls.push({ adminUserId, signal });

            signal?.throwIfAborted();

            if (options.governanceError) {
              throw new GovernanceError(
                "EXECUTIVE_AUTHORITY_REQUIRED",
                403
              );
            }

            if (options.storageError) {
              throw new Error("Private storage detail");
            }

            return {
              ok: true,
              authorizations: [
                {
                  workflow: "registration_outreach",
                  status: "not_authorized",
                  authorization: null
                },
                {
                  workflow: "incoming_reply",
                  status: "not_authorized",
                  authorization: null
                }
              ],
              executionFlags: {
                autonomousCorrespondence: false
              }
            };
          },


          async changeSkipperStandingAuthority(input, signal) {
            calls.push({ input, signal });

            if (options.governanceError) {
              throw new GovernanceError(
                "EXECUTIVE_AUTHORITY_REQUIRED",
                403
              );
            }

            if (options.storageError) {
              throw new Error("Private storage detail");
            }

            return {
              ok: true,
              auditId: "synthetic-audit"
            };
          }
        };
      }

      throw new Error("Unexpected import: " + name);
    }
  });

  async function run(body = valid, config = {}) {
    const headers = new Headers({
      origin,
      "content-type": "application/json"
    });

    for (const [key, value] of Object.entries(
      config.headers ?? {}
    )) {
      if (value === null) {
        headers.delete(key);
      } else {
        headers.set(key, value);
      }
    }

    const request = new Request(origin + "/api/test", {
      method: "POST",
      headers,
      body: config.noBody
        ? undefined
        : config.raw
          ? body
          : JSON.stringify(body),
      signal: config.signal,
      duplex: "half"
    });

    const req = {
      headers: request.headers,
      body: request.body,
      signal: request.signal,
      nextUrl: new URL(request.url)
    };

    return mod.exports.POST(req);
  }


  async function get(config = {}) {
    const request = new Request(
      origin + "/api/test" + (config.query ?? ""),
      {
        method: "GET",
        signal: config.signal
      }
    );

    return mod.exports.GET({
      headers: request.headers,
      signal: request.signal,
      nextUrl: new URL(request.url)
    });
  }

  return { run, calls, get, statusCalls };

}

test("valid legacy grant requires a governed request", async () => {
  const f = fixture();
  const response = await f.run();

  assert.equal(response.status, 410);
  assert.equal((await response.json()).code, "GOVERNED_REQUEST_REQUIRED");
  assert.equal(f.calls.length, 0);
});

test("unauthenticated request cannot mutate authority", async () => {
  const f = fixture({ unauthorized: true });

  assert.equal((await f.run()).status, 401);
  assert.equal(f.calls.length, 0);
});

test("cross-origin request is rejected", async () => {
  const f = fixture();

  const response = await f.run(valid, {
    headers: { origin: "https://untrusted.test" }
  });

  assert.equal(response.status, 403);
  assert.equal(f.calls.length, 0);
});

test("missing origin is rejected", async () => {
  const f = fixture();

  const response = await f.run(valid, {
    headers: { origin: null }
  });

  assert.equal(response.status, 403);
  assert.equal(f.calls.length, 0);
});

test("caller cannot override administrator identity", async () => {
  const f = fixture();

  assert.equal(
    (await f.run({ ...valid, adminUserId: 99 })).status,
    400
  );

  assert.equal(f.calls.length, 0);
});

test("unknown request properties are rejected", async () => {
  const f = fixture();

  assert.equal(
    (await f.run({ ...valid, bypass: true })).status,
    400
  );

  assert.equal(f.calls.length, 0);
});

test("human confirmation cannot be omitted", async () => {
  const f = fixture();

  const { humanConfirmed, ...body } = valid;

  assert.equal((await f.run(body)).status, 400);
  assert.equal(f.calls.length, 0);
});

test("false human confirmation is rejected", async () => {
  const f = fixture();

  assert.equal(
    (await f.run({
      ...valid,
      humanConfirmed: false
    })).status,
    400
  );

  assert.equal(f.calls.length, 0);
});

test("unsupported workflow is rejected", async () => {
  const f = fixture();

  assert.equal(
    (await f.run({
      ...valid,
      workflow: "deployment"
    })).status,
    400
  );
});

test("unsupported action is rejected", async () => {
  const f = fixture();

  assert.equal(
    (await f.run({
      ...valid,
      action: "override"
    })).status,
    400
  );
});

test("grant requires explicit duration", async () => {
  const f = fixture();

  const { durationHours, ...body } = valid;

  assert.equal((await f.run(body)).status, 400);
});

test("grant duration cannot exceed 720 hours", async () => {
  const f = fixture();

  assert.equal(
    (await f.run({
      ...valid,
      durationHours: 721
    })).status,
    400
  );
});

test("resume cannot extend authorization duration", async () => {
  const f = fixture();

  assert.equal(
    (await f.run({
      ...valid,
      expectedAuthorityGeneration:
        "11111111-1111-4111-8111-111111111111",
      action: "resume"
    })).status,
    400
  );

  assert.equal(f.calls.length, 0);
});

test("valid legacy suspension cannot execute directly", async () => {
  const f = fixture();

  const { durationHours, ...body } = valid;

  assert.equal(
    (await f.run({
      ...body,
      expectedAuthorityGeneration:
        "11111111-1111-4111-8111-111111111111",
      action: "suspend"
    })).status,
    410
  );

  assert.equal(f.calls.length, 0);
});

test("unsupported content type is rejected", async () => {
  const f = fixture();

  const response = await f.run(valid, {
    headers: {
      "content-type": "text/plain"
    }
  });

  assert.equal(response.status, 415);
  assert.equal(f.calls.length, 0);
});

test("malformed JSON cannot mutate authority", async () => {
  const f = fixture();

  assert.equal(
    (await f.run("{invalid", { raw: true })).status,
    400
  );

  assert.equal(f.calls.length, 0);
});

test("oversized request is rejected", async () => {
  const f = fixture();

  const response = await f.run({
    ...valid,
    rationale: "x".repeat(9000)
  });

  assert.equal(response.status, 413);
  assert.equal(f.calls.length, 0);
});

test("retired legacy mutation cannot invoke governance service", async () => {
  const f = fixture({ governanceError: true });

  const response = await f.run();

  assert.equal(response.status, 410);
  assert.equal((await response.json()).code, "GOVERNED_REQUEST_REQUIRED");
  assert.equal(f.calls.length, 0);
});

test("retired legacy mutation never reaches storage", async () => {
  const f = fixture({ storageError: true });

  const response = await f.run();

  assert.equal(response.status, 410);
  const body = await response.text();
  assert.match(body, /GOVERNED_REQUEST_REQUIRED/);
  assert.doesNotMatch(body, /Private storage detail/);
  assert.equal(f.calls.length, 0);
});

test("governance responses cannot be cached", async () => {
  const f = fixture();

  const response = await f.run();

  assert.equal(
    response.headers.get("cache-control"),
    "private, no-store"
  );

  assert.equal(
    response.headers.get("x-content-type-options"),
    "nosniff"
  );
});


test("authenticated GET retrieves authority status", async () => {
  const f = fixture();
  const response = await f.get();

  assert.equal(response.status, 200);
  assert.equal(f.statusCalls.length, 1);
  assert.equal(f.statusCalls[0].adminUserId, 7);

  const body = await response.json();

  assert.equal(body.ok, true);
  assert.equal(body.authorizations.length, 2);
  assert.equal(f.calls.length, 0);
});

test("unauthenticated GET cannot disclose authority", async () => {
  const f = fixture({ unauthorized: true });

  assert.equal((await f.get()).status, 401);
  assert.equal(f.statusCalls.length, 0);
  assert.equal(f.calls.length, 0);
});

test("GET ignores caller supplied administrator identity", async () => {
  const f = fixture();

  const response = await f.get({
    query: "?adminUserId=99"
  });

  assert.equal(response.status, 200);
  assert.equal(f.statusCalls[0].adminUserId, 7);
});

test("GET cannot execute governance mutations", async () => {
  const f = fixture();

  await f.get({
    query: "?action=grant&humanConfirmed=true"
  });

  assert.equal(f.calls.length, 0);
  assert.equal(f.statusCalls.length, 1);
});

test("GET preserves executive authority denial", async () => {
  const f = fixture({ governanceError: true });

  const response = await f.get();

  assert.equal(response.status, 403);
  assert.equal(
    (await response.json()).code,
    "EXECUTIVE_AUTHORITY_REQUIRED"
  );
});

test("GET storage failures conceal private details", async () => {
  const f = fixture({ storageError: true });

  const response = await f.get();

  assert.equal(response.status, 503);

  const body = await response.text();

  assert.match(body, /GOVERNANCE_UNAVAILABLE/);
  assert.doesNotMatch(body, /Private storage detail/);
});

test("GET authentication failure prevents disclosure", async () => {
  const f = fixture({ authError: true });

  assert.equal((await f.get()).status, 503);
  assert.equal(f.statusCalls.length, 0);
  assert.equal(f.calls.length, 0);
});

test("GET responses are private and noncacheable", async () => {
  const f = fixture();

  const response = await f.get();

  assert.equal(
    response.headers.get("cache-control"),
    "private, no-store"
  );

  assert.equal(
    response.headers.get("x-content-type-options"),
    "nosniff"
  );
});


test("malformed UTF-8 cannot reach governance", async () => {
  const f = fixture();

  const response = await f.run(
    new Uint8Array([0xff, 0xfe]),
    { raw: true }
  );

  assert.equal(response.status, 400);
  assert.equal(
    (await response.json()).code,
    "INVALID_UTF8"
  );

  assert.equal(f.calls.length, 0);
});

test("missing body cannot reach governance", async () => {
  const f = fixture();

  const response = await f.run(
    valid,
    { noBody: true }
  );

  assert.equal(response.status, 400);
  assert.equal(
    (await response.json()).code,
    "INVALID_REQUEST"
  );

  assert.equal(f.calls.length, 0);
});

test("cancelled request cannot reach governance", async () => {
  const f = fixture();
  const controller = new AbortController();

  controller.abort();

  const response = await f.run(valid, {
    signal: controller.signal
  });

  assert.equal(response.status, 400);
  assert.equal(
    (await response.json()).code,
    "REQUEST_CANCELLED"
  );

  assert.equal(f.calls.length, 0);
});

test("stalled request cannot reach governance", {
  timeout: 10000
}, async () => {
  const f = fixture();

  const stream = new ReadableStream({});

  const response = await f.run(stream, {
    raw: true
  });

  assert.equal(response.status, 408);
  assert.equal(
    (await response.json()).code,
    "REQUEST_TIMEOUT"
  );

  assert.equal(f.calls.length, 0);
});

test("interrupted stream cannot reach governance", {
  timeout: 3000
}, async () => {
  const f = fixture();
  const controller = new AbortController();

  const stream = new ReadableStream({});

  const pending = f.run(stream, {
    raw: true,
    signal: controller.signal
  });

  setTimeout(() => controller.abort(), 25);

  const response = await pending;

  assert.equal(response.status, 400);
  assert.equal(
    (await response.json()).code,
    "REQUEST_CANCELLED"
  );

  assert.equal(f.calls.length, 0);
});

test("API requires explicit generation evidence", async () => {
  const f = fixture();

  const {
    expectedAuthorityGeneration,
    ...body
  } = valid;

  assert.equal((await f.run(body)).status, 400);
  assert.equal(f.calls.length, 0);
});

test("API rejects malformed generation evidence", async () => {
  const generation =
    "11111111-1111-4111-8111-111111111111";

  for (const value of [
    false,
    123,
    {},
    [],
    "",
    generation + "\n",
    generation + "\r\n",
    generation + " "
  ]) {
    const f = fixture();

    const response = await f.run({
      ...valid,
      expectedAuthorityGeneration: value
    });

    assert.equal(response.status, 400);
    assert.equal(f.calls.length, 0);
  }
});

test("API rejects null generation for lifecycle mutations", async () => {
  const { durationHours, ...body } = valid;

  for (const action of ["suspend", "resume", "revoke"]) {
    const f = fixture();

    const response = await f.run({
      ...body,
      action,
      expectedAuthorityGeneration: null
    });

    assert.equal(response.status, 400);
    assert.equal(f.calls.length, 0);
  }
});

test("valid legacy revocation cannot bypass registered execution", async () => {
  const f = fixture();

  const generation =
    "11111111-1111-4111-8111-111111111111";

  const { durationHours, ...body } = valid;

  const response = await f.run({
    ...body,
    action: "revoke",
    expectedAuthorityGeneration: generation
  });

  assert.equal(response.status, 410);
  assert.equal((await response.json()).code, "GOVERNED_REQUEST_REQUIRED");
  assert.equal(f.calls.length, 0);
});
