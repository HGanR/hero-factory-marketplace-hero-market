import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const SOURCE = readFileSync(
  new URL(
    "./skipper-commercial-recovery-admin.ts",
    import.meta.url,
  ),
  "utf8",
);

const ORIGIN = "https://troothhurtz.app";

type RequestOptions = {
  method?: string;
  url?: string;
  origin?: string | null;
  fetchSite?: string | null;
  signal?: AbortSignal;
  extraHeaders?: Record<string, string>;
};

function request(options: RequestOptions = {}) {
  const headers = new Headers(options.extraHeaders);

  if (options.origin !== null) {
    headers.set(
      "origin",
      options.origin ?? ORIGIN,
    );
  }

  if (options.fetchSite !== null) {
    headers.set(
      "sec-fetch-site",
      options.fetchSite ?? "same-origin",
    );
  }

  return {
    method: options.method ?? "POST",
    url: options.url ?? `${ORIGIN}/api/admin/recovery`,
    headers,
    signal:
      options.signal ?? new AbortController().signal,
  };
}

type HarnessOptions = {
  administratorId?: unknown;
  error?: Error;
  duringAuthentication?: () => void;
};

function harness(options: HarnessOptions = {}) {
  const calls: unknown[] = [];

  const compiled = ts.transpileModule(SOURCE, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }).outputText;

  const module = {
    exports: {} as Record<string, any>,
  };

  runInNewContext(compiled, {
    module,
    exports: module.exports,
    URL,
    AbortSignal,
    AbortController,

    require(name: string) {
      if (name === "server-only") return {};

      if (
        name ===
        "@/lib/admin/require-skipper-correspondence-admin"
      ) {
        return {
          async requireSkipperCorrespondenceAdmin(
            req: unknown,
          ) {
            calls.push(req);

            options.duringAuthentication?.();

            if (options.error) {
              throw options.error;
            }

            return Object.prototype.hasOwnProperty.call(
              options,
              "administratorId",
            )
              ? options.administratorId
              : 42;
          },
        };
      }

      throw new Error(
        `Unexpected dependency: ${name}`,
      );
    },

    fetch() {
      throw new Error(
        "External transmission prohibited",
      );
    },
  });

  return {
    calls,
    authorize:
      module.exports.authorizeSkipperRecoveryAdministrator,
  };
}

function assertRestricted(result: any) {
  assert.equal(result.mutationAuthorized, false);
  assert.equal(result.ownershipReleaseAllowed, false);
  assert.equal(result.transmissionAllowed, false);
  assert.equal(
    result.transactionalRevalidationRequired,
    true,
  );
}

test("valid administrator request is authorized", async () => {
  const h = harness();
  const req = request();

  const result = await h.authorize(req);

  assert.equal(result.authorized, true);
  assert.equal(result.administratorId, 42);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0], req);

  assertRestricted(result);
});

test("administrator identity comes from server guard", async () => {
  const h = harness({ administratorId: 73 });

  const req = {
    ...request({
      extraHeaders: {
        "x-admin-user-id": "999",
        "x-administrator-id": "999",
      },
    }),
    administratorId: 999,
    userId: 999,
    isAdmin: true,
  };

  const result = await h.authorize(req);

  assert.equal(result.authorized, true);
  assert.equal(result.administratorId, 73);
  assert.equal(h.calls.length, 1);

  assertRestricted(result);
});

test("spoofed identity cannot replace denied guard", async () => {
  const h = harness({ administratorId: null });

  const result = await h.authorize({
    ...request({
      extraHeaders: {
        "x-admin-user-id": "42",
      },
    }),
    administratorId: 42,
    isAdmin: true,
  });

  assert.equal(result.authorized, false);
  assert.equal(result.administratorId, null);
  assert.equal(
    result.reason,
    "ADMINISTRATOR_NOT_AUTHORIZED",
  );

  assertRestricted(result);
});

test("missing fetch metadata permits valid exact origin", async () => {
  const h = harness();

  const result = await h.authorize(
    request({ fetchSite: null }),
  );

  assert.equal(result.authorized, true);
  assert.equal(h.calls.length, 1);

  assertRestricted(result);
});

test("matching HTTPS nondefault port is accepted", async () => {
  const h = harness();

  const result = await h.authorize(
    request({
      url: "https://troothhurtz.app:8443/api/recovery",
      origin: "https://troothhurtz.app:8443",
    }),
  );

  assert.equal(result.authorized, true);
  assertRestricted(result);
});

for (const method of [
  "GET",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
  "HEAD",
  "post",
]) {
  test(`rejects request method ${method}`, async () => {
    const h = harness();

    const result = await h.authorize(
      request({ method }),
    );

    assert.equal(result.authorized, false);
    assert.equal(result.administratorId, null);
    assert.equal(
      result.reason,
      "INVALID_REQUEST_METHOD",
    );

    assert.equal(h.calls.length, 0);
    assertRestricted(result);
  });
}

const invalidOrigins: [
  string,
  RequestOptions,
][] = [
  ["missing origin", { origin: null }],
  ["empty origin", { origin: "" }],
  ["opaque origin", { origin: "null" }],
  ["malformed origin", { origin: "invalid" }],
  ["foreign domain", {
    origin: "https://example.invalid",
  }],
  ["sibling subdomain", {
    origin: "https://admin.troothhurtz.app",
  }],
  ["lookalike domain", {
    origin: "https://troothhurtz.app.example.invalid",
  }],
  ["insecure origin", {
    origin: "http://troothhurtz.app",
  }],
  ["origin path", {
    origin: `${ORIGIN}/admin`,
  }],
  ["origin trailing slash", {
    origin: `${ORIGIN}/`,
  }],
  ["origin query", {
    origin: `${ORIGIN}?admin=true`,
  }],
  ["origin fragment", {
    origin: `${ORIGIN}#admin`,
  }],
  ["origin credentials", {
    origin: "https://user:pass@troothhurtz.app",
  }],
  ["origin userinfo", {
    origin: "https://user@troothhurtz.app",
  }],
  ["multiple origins", {
    origin: `${ORIGIN}, https://example.invalid`,
  }],
  ["nonmatching port", {
    origin: `${ORIGIN}:8443`,
  }],
  ["noncanonical default port", {
    origin: `${ORIGIN}:443`,
  }],
  ["noncanonical hostname", {
    origin: "https://TROOTHHURTZ.APP",
  }],
  ["insecure request URL", {
    url: "http://troothhurtz.app/api/recovery",
  }],
  ["malformed request URL", {
    url: "invalid",
  }],
  ["request URL credentials", {
    url: "https://user:pass@troothhurtz.app/api/recovery",
  }],
  ["request URL userinfo", {
    url: "https://user@troothhurtz.app/api/recovery",
  }],
  ["foreign request URL", {
    url: "https://example.invalid/api/recovery",
  }],
  ["unsupported request protocol", {
    url: "ftp://troothhurtz.app/api/recovery",
  }],
];

for (const [name, options] of invalidOrigins) {
  test(`rejects ${name}`, async () => {
    const h = harness();

    const result = await h.authorize(
      request(options),
    );

    assert.equal(result.authorized, false);
    assert.equal(result.administratorId, null);
    assert.equal(
      result.reason,
      "INVALID_REQUEST_ORIGIN",
    );

    assert.equal(h.calls.length, 0);
    assertRestricted(result);
  });
}

for (const fetchSite of [
  "cross-site",
  "same-site",
  "none",
  "",
  "unknown",
  "SAME-ORIGIN",
]) {
  test(
    `rejects fetch-site ${JSON.stringify(fetchSite)}`,
    async () => {
      const h = harness();

      const result = await h.authorize(
        request({ fetchSite }),
      );

      assert.equal(result.authorized, false);
      assert.equal(result.administratorId, null);
      assert.equal(
        result.reason,
        "CROSS_SITE_REQUEST",
      );

      assert.equal(h.calls.length, 0);
      assertRestricted(result);
    },
  );
}

const invalidAdministrators: [
  string,
  unknown,
][] = [
  ["null", null],
  ["undefined", undefined],
  ["zero", 0],
  ["negative", -1],
  ["fractional", 1.5],
  ["numeric string", "42"],
  ["boolean", true],
  ["NaN", NaN],
  ["infinity", Infinity],
  ["negative infinity", -Infinity],
  ["unsafe integer", Number.MAX_SAFE_INTEGER + 1],
  ["object", { administratorId: 42 }],
  ["array", [42]],
];

for (const [name, administratorId] of invalidAdministrators) {
  test(`rejects administrator ${name}`, async () => {
    const h = harness({ administratorId });

    const result = await h.authorize(request());

    assert.equal(result.authorized, false);
    assert.equal(result.administratorId, null);
    assert.equal(
      result.reason,
      "ADMINISTRATOR_NOT_AUTHORIZED",
    );

    assert.equal(h.calls.length, 1);
    assertRestricted(result);
  });
}

test("authentication failure propagates without retry", async () => {
  const h = harness({
    error: new Error("SYNTHETIC_AUTH_FAILURE"),
  });

  await assert.rejects(
    h.authorize(request()),
    /SYNTHETIC_AUTH_FAILURE/,
  );

  assert.equal(h.calls.length, 1);
});

test("pre-aborted request prevents authentication", async () => {
  const controller = new AbortController();
  controller.abort();

  const h = harness();

  await assert.rejects(
    h.authorize(
      request({ signal: controller.signal }),
    ),
  );

  assert.equal(h.calls.length, 0);
});

test("pre-aborted parent prevents authentication", async () => {
  const controller = new AbortController();
  controller.abort();

  const h = harness();

  await assert.rejects(
    h.authorize(
      request(),
      controller.signal,
    ),
  );

  assert.equal(h.calls.length, 0);
});

test("request cancellation during authentication denies result", async () => {
  const controller = new AbortController();

  const h = harness({
    duringAuthentication: () => controller.abort(),
  });

  await assert.rejects(
    h.authorize(
      request({ signal: controller.signal }),
    ),
  );

  assert.equal(h.calls.length, 1);
});

test("parent cancellation during authentication denies result", async () => {
  const controller = new AbortController();

  const h = harness({
    duringAuthentication: () => controller.abort(),
  });

  await assert.rejects(
    h.authorize(
      request(),
      controller.signal,
    ),
  );

  assert.equal(h.calls.length, 1);
});

test("valid combined cancellation signals permit authentication", async () => {
  const parent = new AbortController();
  const child = new AbortController();

  const h = harness();

  const result = await h.authorize(
    request({ signal: child.signal }),
    parent.signal,
  );

  assert.equal(result.authorized, true);
  assert.equal(h.calls.length, 1);
  assertRestricted(result);
});
