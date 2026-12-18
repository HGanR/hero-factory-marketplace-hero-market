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

const previous =
  "11111111-1111-4111-8111-111111111111";

const replacement =
  "22222222-2222-4222-8222-222222222222";

const auditId =
  "33333333-3333-4333-8333-333333333333";

const mutation = {
  workflow: "registration_outreach",
  action: "revoke",
  rationale: "Executive confirmed revocation.",
  humanConfirmed: true,
  expectedAuthorityGeneration: previous
};

function receipt(generation = replacement) {
  return {
    ok: true,
    auditId,
    workflow: mutation.workflow,
    action: mutation.action,
    authorization: {
      authorityGeneration: generation
    }
  };
}

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      "Content-Type": "application/json"
    }
  });
}

function fixture(handler, options = {}) {
  const calls = [];
  const timers = [];

  function load(filename, dependencies = {}) {
    const mod = { exports: {} };

    const source = fs.readFileSync(
      path.join(root, filename),
      "utf8"
    );

    const code = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022
      }
    }).outputText;

    vm.runInNewContext(code, {
      module: mod,
      exports: mod.exports,
      require(name) {
        if (Object.hasOwn(dependencies, name)) {
          return dependencies[name];
        }
        throw new Error("Unexpected dependency: " + name);
      },
      AbortController,
      TextDecoder,
      performance,
      setTimeout(fn, delay) {
        timers.push(delay);

        return setTimeout(
          fn,
          options.fastTimeout ? 25 : delay
        );
      },
      clearTimeout,
      fetch: async (url, init) => {
        calls.push({ url, init });
        return handler(url, init);
      }
    });

    return mod.exports;
  }

  const state = load(
    "skipper-authority-panel-state.ts"
  );

  const transport = load(
    "skipper-authority-transport.ts",
    {
      "./skipper-authority-panel-state": state
    }
  );

  return { ...transport, calls, timers };
}

async function denied(promise, outcome, code) {
  await assert.rejects(
    promise,
    error =>
      error.name === "AuthorityTransportError" &&
      error.outcome === outcome &&
      (!code || error.code === code)
  );
}

test("mutation uses fixed same-origin authenticated transport", async () => {
  const f = fixture(() => json(receipt()));

  const result =
    await f.submitAuthorityMutation(mutation);

  assert.equal(result.auditId, auditId);
  assert.equal(result.authorityGeneration, replacement);
  assert.equal(f.calls.length, 1);

  const { url, init } = f.calls[0];

  assert.equal(
    url,
    "/api/admin/executive-agent/skipper/standing-authority"
  );

  assert.equal(init.method, "POST");
  assert.equal(init.credentials, "same-origin");
  assert.equal(init.mode, "same-origin");
  assert.equal(init.cache, "no-store");
  assert.equal(init.redirect, "error");
  assert.equal(init.headers.Accept, "application/json");

  assert.equal(
    init.headers["Content-Type"],
    "application/json"
  );

  assert.deepEqual(
    JSON.parse(init.body),
    mutation
  );

  assert.deepEqual(f.timers, [15000]);
});

test("GET never submits a mutation body", async () => {
  const f = fixture(() => json({ ok: false }));

  await denied(
    f.fetchAuthoritySnapshot(),
    "unavailable",
    "INVALID_AUTHORITY_SNAPSHOT"
  );

  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].init.method, "GET");
  assert.equal(f.calls[0].init.body, undefined);
});

test("obsolete generation conflict is explicitly rejected", async () => {
  const f = fixture(() => json({
    ok: false,
    code: "AUTHORITY_GENERATION_CONFLICT"
  }, 409));

  await denied(
    f.submitAuthorityMutation(mutation),
    "rejected",
    "AUTHORITY_GENERATION_CONFLICT"
  );

  assert.equal(f.calls.length, 1);
});

test("unrecognized conflict remains uncertain", async () => {
  const f = fixture(() => json({
    ok: false,
    code: "UNKNOWN_CONFLICT"
  }, 409));

  await denied(
    f.submitAuthorityMutation(mutation),
    "uncertain"
  );

  assert.equal(f.calls.length, 1);
});

test("unchanged generation cannot confirm mutation", async () => {
  const f = fixture(() => json(receipt(previous)));

  await denied(
    f.submitAuthorityMutation(mutation),
    "uncertain",
    "INVALID_AUTHORITY_RECEIPT"
  );

  assert.equal(f.calls.length, 1);
});

test("incorrect workflow cannot confirm mutation", async () => {
  const f = fixture(() => json({
    ...receipt(),
    workflow: "incoming_reply"
  }));

  await denied(
    f.submitAuthorityMutation(mutation),
    "uncertain",
    "INVALID_AUTHORITY_RECEIPT"
  );
});

test("missing audit evidence cannot confirm mutation", async () => {
  const f = fixture(() => json({
    ...receipt(),
    auditId: null
  }));

  await denied(
    f.submitAuthorityMutation(mutation),
    "uncertain",
    "INVALID_AUTHORITY_RECEIPT"
  );
});

test("network failure never retries a mutation", async () => {
  const f = fixture(() => {
    throw new Error("Private network failure");
  });

  await denied(
    f.submitAuthorityMutation(mutation),
    "uncertain",
    "AUTHORITY_TRANSPORT_UNAVAILABLE"
  );

  assert.equal(f.calls.length, 1);
});

test("server failure remains uncertain without retry", async () => {
  const f = fixture(() => json({
    ok: false
  }, 503));

  await denied(
    f.submitAuthorityMutation(mutation),
    "uncertain"
  );

  assert.equal(f.calls.length, 1);
});

test("HTML response cannot confirm mutation", async () => {
  const f = fixture(() => new Response(
    "<html>Unexpected login page</html>",
    {
      headers: {
        "Content-Type": "text/html"
      }
    }
  ));

  await denied(
    f.submitAuthorityMutation(mutation),
    "uncertain"
  );
});

test("malformed JSON cannot confirm mutation", async () => {
  const f = fixture(() => new Response("{", {
    headers: {
      "Content-Type": "application/json"
    }
  }));

  await denied(
    f.submitAuthorityMutation(mutation),
    "uncertain"
  );
});

test("malformed UTF-8 cannot confirm mutation", async () => {
  const f = fixture(() => new Response(
    Uint8Array.from([0xff, 0xfe]),
    {
      headers: {
        "Content-Type": "application/json"
      }
    }
  ));

  await denied(
    f.submitAuthorityMutation(mutation),
    "uncertain"
  );
});

test("oversized response is rejected", async () => {
  const f = fixture(() => json({
    ...receipt(),
    padding: "x".repeat(32769)
  }));

  await denied(
    f.submitAuthorityMutation(mutation),
    "uncertain"
  );
});

test("excessive response chunks are rejected", async () => {
  let chunks = 0;

  const stream = new ReadableStream({
    pull(controller) {
      chunks++;

      if (chunks > 5000) {
        controller.close();
        return;
      }

      controller.enqueue(
        new Uint8Array([32])
      );
    }
  });

  const f = fixture(() => new Response(stream, {
    headers: {
      "Content-Type": "application/json"
    }
  }));

  await denied(
    f.submitAuthorityMutation(mutation),
    "uncertain"
  );

  assert.ok(chunks < 5000);
});

test("pre-cancelled mutation never reaches network", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture(() => json(receipt()));

  await denied(
    f.submitAuthorityMutation(
      mutation,
      controller.signal
    ),
    "rejected",
    "REQUEST_CANCELLED"
  );

  assert.equal(f.calls.length, 0);
});

test("interrupted mutation remains uncertain", async () => {
  const controller = new AbortController();

  const f = fixture(() =>
    new Promise(() => {})
  );

  const pending = f.submitAuthorityMutation(
    mutation,
    controller.signal
  );

  controller.abort();

  await denied(
    pending,
    "uncertain",
    "REQUEST_INTERRUPTED"
  );

  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].init.signal.aborted, true);
});

test("stalled network expires without retry", async () => {
  const f = fixture(
    () => new Promise(() => {}),
    { fastTimeout: true }
  );

  await denied(
    f.submitAuthorityMutation(mutation),
    "uncertain",
    "REQUEST_INTERRUPTED"
  );

  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.timers, [15000]);
});

test("stalled response reader is cancelled", async () => {
  let cancelled = false;

  const stream = new ReadableStream({
    pull() {
      return new Promise(() => {});
    },
    cancel() {
      cancelled = true;
    }
  });

  const f = fixture(
    () => new Response(stream, {
      headers: {
        "Content-Type": "application/json"
      }
    }),
    { fastTimeout: true }
  );

  await denied(
    f.submitAuthorityMutation(mutation),
    "uncertain",
    "REQUEST_INTERRUPTED"
  );

  await new Promise(resolve =>
    setImmediate(resolve)
  );

  assert.equal(cancelled, true);
  assert.equal(stream.locked, false);
  assert.equal(f.calls.length, 1);
});

test("reviewed generation cannot change during request", async () => {
  let finish;

  const request = { ...mutation };

  const f = fixture(() =>
    new Promise(resolve => {
      finish = resolve;
    })
  );

  const pending =
    f.submitAuthorityMutation(request);

  request.expectedAuthorityGeneration =
    replacement;

  finish(json(receipt()));

  const result = await pending;

  assert.equal(
    result.authorityGeneration,
    replacement
  );

  assert.equal(
    JSON.parse(f.calls[0].init.body)
      .expectedAuthorityGeneration,
    previous
  );
});
