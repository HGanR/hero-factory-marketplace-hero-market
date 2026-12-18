const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync(
  path.resolve(
    __dirname,
    "../../src/lib/marketplace/skipper-request-body.ts"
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
  TextDecoder,
  setTimeout,
  clearTimeout,
  require(name) {
    if (name === "server-only") return {};
    throw new Error("Unexpected import: " + name);
  }
});

const read = mod.exports.readSkipperRequestJson;

function request(chunks, signal) {
  return {
    signal: signal ?? new AbortController().signal,
    body: new ReadableStream({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(
            typeof chunk === "string"
              ? new TextEncoder().encode(chunk)
              : chunk
          );
        }

        controller.close();
      }
    })
  };
}

async function rejectsCode(promise, code, status) {
  await assert.rejects(promise, error =>
    error.code === code &&
    error.httpStatus === status
  );
}

test("valid JSON is accepted", async () => {
  const result = await read(
    request(['{"confirmed":true}']),
    1024
  );

  assert.equal(result.confirmed, true);
});

test("split UTF-8 characters decode correctly", async () => {
  const bytes = new TextEncoder().encode(
    '{"value":"é"}'
  );

  const split = bytes.indexOf(0xc3) + 1;

  const result = await read(
    request([
      bytes.slice(0, split),
      bytes.slice(split)
    ]),
    1024
  );

  assert.equal(result.value, "é");
});

test("missing request body is rejected", async () => {
  await rejectsCode(
    read({
      body: null,
      signal: new AbortController().signal
    }, 1024),
    "INVALID_REQUEST", 400
  );
});

test("invalid JSON is rejected", async () => {
  await rejectsCode(
    read(request(["{invalid"]), 1024),
    "INVALID_JSON", 400
  );
});

test("invalid UTF-8 is rejected", async () => {
  await rejectsCode(
    read(request([
      new Uint8Array([0xff, 0xfe])
    ]), 1024),
    "INVALID_UTF8", 400
  );
});

test("truncated UTF-8 is rejected", async () => {
  await rejectsCode(
    read(request([
      new Uint8Array([0xc3])
    ]), 1024),
    "INVALID_UTF8", 400
  );
});

test("exact byte limit is accepted", async () => {
  const result = await read(
    request(['{"a":1}']),
    7
  );

  assert.equal(result.a, 1);
});

test("oversized body is rejected", async () => {
  await rejectsCode(
    read(request(["12345678"]), 7),
    "PAYLOAD_TOO_LARGE", 413
  );
});

test("stalled request expires and releases reader", async () => {
  let cancelled = false;

  const body = new ReadableStream({
    cancel() {
      cancelled = true;
    }
  });

  await rejectsCode(
    read({
      body,
      signal: new AbortController().signal
    }, 1024, 25),
    "REQUEST_TIMEOUT", 408
  );

  assert.equal(cancelled, true);
  assert.equal(body.locked, false);
});

test("stalled cancellation cannot delay timeout response", async () => {
  const body = new ReadableStream({
    cancel() {
      return new Promise(() => {});
    }
  });

  await rejectsCode(
    read({
      body,
      signal: new AbortController().signal
    }, 1024, 25),
    "REQUEST_TIMEOUT", 408
  );

  assert.equal(body.locked, false);
});

test("interrupted request cancels pending read", async () => {
  const controller = new AbortController();

  const body = new ReadableStream({});

  const pending = read({
    body,
    signal: controller.signal
  }, 1024, 1000);

  controller.abort();

  await rejectsCode(
    pending,
    "REQUEST_CANCELLED", 400
  );

  assert.equal(body.locked, false);
});

test("already cancelled request is rejected", async () => {
  const controller = new AbortController();

  controller.abort();

  await rejectsCode(
    read(
      request(["{}"], controller.signal),
      1024
    ),
    "REQUEST_CANCELLED", 400
  );
});

test("stream failure rejects incomplete request", async () => {
  const body = new ReadableStream({
    start(controller) {
      controller.error(new Error("Private detail"));
    }
  });

  await rejectsCode(
    read({
      body,
      signal: new AbortController().signal
    }, 1024),
    "INVALID_REQUEST", 400
  );

  assert.equal(body.locked, false);
});

test("invalid reader configuration fails closed", async () => {
  for (const limit of [0, -1, NaN, 65537]) {
    await assert.rejects(
      read(request(["{}"]), limit),
      /INVALID_REQUEST_READER_CONFIGURATION/
    );
  }
});
