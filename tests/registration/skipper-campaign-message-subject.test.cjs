const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const { createHash } = require("node:crypto");

const filename =
  "src/lib/executive-agent/skipper-campaign-message-subject.ts";

const compiled = ts.transpileModule(
  fs.readFileSync(filename, "utf8"),
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }
).outputText;

const moduleObject = { exports: {} };

vm.runInNewContext(compiled, {
  module: moduleObject,
  exports: moduleObject.exports,

  require(name) {
    if (name === "server-only") return {};

    if (name === "node:crypto") {
      return { createHash };
    }

    throw new Error("Unexpected dependency: " + name);
  },
}, { filename });

const {
  deriveSkipperCampaignSubjectDigest: derive,
  extractSkipperCampaignMessageSubject: extract,
} = moduleObject.exports;

const SUBJECT = "Re: Registration assistance";

function digest(subject) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        "skipper-campaign-message-subject-v1",
        subject,
      ]),
      "utf8"
    )
    .digest("hex");
}

const EXPECTED = digest(SUBJECT);

function payload(subject = SUBJECT) {
  return {
    headers: [
      {
        name: "From",
        value: "member@example.test",
      },
      {
        name: "Subject",
        value: subject,
      },
    ],
  };
}

test("valid subject matches independently computed digest", () => {
  const result = extract(payload(), EXPECTED);

  assert.ok(result);
  assert.equal(result.subject, SUBJECT);
  assert.equal(result.subjectDigest, EXPECTED);
  assert.equal(result.subjectDigestVersion, 1);
  assert.equal(result.subjectBindingConfirmed, true);
});

test("subject evidence is frozen and remains untrusted", () => {
  const result = extract(payload(), EXPECTED);

  assert.ok(result);
  assert.ok(Object.isFrozen(result));
  assert.equal(result.untrustedContent, true);

  for (const field of [
    "senderIdentityVerified",
    "cryptographicAuthenticationVerified",
    "replyAuthorized",
    "notificationAuthorized",
    "transmissionAuthorized",
    "ownershipReleaseAllowed",
  ]) {
    assert.equal(result[field], false, field);
  }
});

test("digest derivation matches established namespace", () => {
  assert.equal(derive(SUBJECT), EXPECTED);
});

test("substituted subject is rejected", () => {
  assert.equal(
    extract(payload("Substituted subject"), EXPECTED),
    null
  );
});

test("substituted digest is rejected", () => {
  assert.equal(
    extract(payload(), digest("Different subject")),
    null
  );
});

test("subject header name is case insensitive", () => {
  const input = payload();
  input.headers[1].name = "sUbJeCt";

  assert.equal(
    extract(input, EXPECTED).subject,
    SUBJECT
  );
});

test("subject case is preserved", () => {
  const subject = "Account Inquiry";

  assert.equal(
    extract(payload(subject), digest(subject)).subject,
    subject
  );

  assert.equal(
    extract(payload(subject.toLowerCase()), digest(subject)),
    null
  );
});

test("subject whitespace is preserved", () => {
  const subject = " Account inquiry ";

  assert.equal(
    extract(payload(subject), digest(subject)).subject,
    subject
  );

  assert.equal(
    extract(payload(subject.trim()), digest(subject)),
    null
  );
});

test("unicode subject is preserved", () => {
  const subject = "Registration — café — 日本語";

  assert.equal(derive(subject), digest(subject));

  assert.equal(
    extract(payload(subject), digest(subject)).subject,
    subject
  );
});

test("maximum permitted subject length is accepted", () => {
  const subject = "a".repeat(998);

  assert.equal(
    extract(payload(subject), digest(subject)).subject,
    subject
  );
});

for (const [label, subject] of [
  ["empty", ""],
  ["whitespace only", "   "],
  ["oversized", "a".repeat(999)],
  ["newline", "Subject\nInjected"],
  ["carriage return", "Subject\rInjected"],
  ["null byte", "Subject\x00Injected"],
  ["tab", "Subject\tInjected"],
  ["delete control", "Subject\x7fInjected"],
]) {
  test(`reject ${label} subject`, () => {
    assert.equal(derive(subject), null);

    assert.equal(
      extract(payload(subject), digest(subject)),
      null
    );
  });
}

for (const [label, value] of [
  ["missing", undefined],
  ["null", null],
  ["numeric", 123],
  ["empty", ""],
  ["short", "a".repeat(63)],
  ["long", "a".repeat(65)],
  ["uppercase", "A".repeat(64)],
  ["nonhex", "z".repeat(64)],
  ["trailing newline", EXPECTED + "\n"],
]) {
  test(`reject ${label} expected digest`, () => {
    assert.equal(extract(payload(), value), null);
  });
}

for (const [label, input] of [
  ["null payload", null],
  ["array payload", []],
  ["string payload", "subject"],
  ["missing headers", {}],
  ["null headers", { headers: null }],
  ["nonarray headers", { headers: {} }],
  ["empty headers", { headers: [] }],
  ["missing subject", {
    headers: [
      { name: "From", value: "member@example.test" },
    ],
  }],
  ["malformed header", { headers: [null] }],
  ["missing header name", {
    headers: [{ value: SUBJECT }],
  }],
  ["missing header value", {
    headers: [{ name: "Subject" }],
  }],
  ["numeric header value", {
    headers: [{ name: "Subject", value: 123 }],
  }],
  ["invalid header name", {
    headers: [{ name: "Subject ", value: SUBJECT }],
  }],
  ["oversized header name", {
    headers: [{ name: "a".repeat(101), value: SUBJECT }],
  }],
]) {
  test(`reject ${label}`, () => {
    assert.equal(extract(input, EXPECTED), null);
  });
}

test("duplicate identical subject headers are rejected", () => {
  const input = payload();

  input.headers.push({
    name: "Subject",
    value: SUBJECT,
  });

  assert.equal(extract(input, EXPECTED), null);
});

test("duplicate conflicting subject headers are rejected", () => {
  const input = payload();

  input.headers.push({
    name: "subject",
    value: "Different subject",
  });

  assert.equal(extract(input, EXPECTED), null);
});

test("maximum permitted header count is accepted", () => {
  const input = payload();

  while (input.headers.length < 100) {
    input.headers.push({
      name: "X-Test",
      value: "synthetic",
    });
  }

  assert.ok(extract(input, EXPECTED));
});

test("oversized header collection is rejected", () => {
  const input = payload();

  while (input.headers.length < 101) {
    input.headers.push({
      name: "X-Test",
      value: "synthetic",
    });
  }

  assert.equal(extract(input, EXPECTED), null);
});

test("oversized unrelated header is rejected", () => {
  const input = payload();

  input.headers.push({
    name: "X-Test",
    value: "a".repeat(8193),
  });

  assert.equal(extract(input, EXPECTED), null);
});

test("control character in unrelated header is rejected", () => {
  const input = payload();

  input.headers.push({
    name: "X-Test",
    value: "invalid\nheader",
  });

  assert.equal(extract(input, EXPECTED), null);
});

test("inherited headers are rejected", () => {
  const input = Object.create(payload());

  assert.equal(extract(input, EXPECTED), null);
});

test("inherited subject value is rejected", () => {
  const input = payload();

  input.headers[1] = Object.create({
    name: "Subject",
    value: SUBJECT,
  });

  assert.equal(extract(input, EXPECTED), null);
});

test("payload header accessor is never evaluated", () => {
  let invoked = false;

  const input = {};

  Object.defineProperty(input, "headers", {
    enumerable: true,

    get() {
      invoked = true;
      return payload().headers;
    },
  });

  assert.equal(extract(input, EXPECTED), null);
  assert.equal(invoked, false);
});

test("subject value accessor is never evaluated", () => {
  let invoked = false;

  const input = payload();

  Object.defineProperty(input.headers[1], "value", {
    enumerable: true,

    get() {
      invoked = true;
      return SUBJECT;
    },
  });

  assert.equal(extract(input, EXPECTED), null);
  assert.equal(invoked, false);
});

test("header name accessor is never evaluated", () => {
  let invoked = false;

  const input = payload();

  Object.defineProperty(input.headers[1], "name", {
    enumerable: true,

    get() {
      invoked = true;
      return "Subject";
    },
  });

  assert.equal(extract(input, EXPECTED), null);
  assert.equal(invoked, false);
});

test("array entry accessor is never evaluated", () => {
  let invoked = false;

  const input = payload();

  Object.defineProperty(input.headers, "1", {
    enumerable: true,

    get() {
      invoked = true;

      return {
        name: "Subject",
        value: SUBJECT,
      };
    },
  });

  assert.equal(extract(input, EXPECTED), null);
  assert.equal(invoked, false);
});

test("sparse header arrays are rejected", () => {
  const input = payload();

  delete input.headers[0];

  assert.equal(extract(input, EXPECTED), null);
});

test("nonenumerable subject value is rejected", () => {
  const input = payload();

  Object.defineProperty(input.headers[1], "value", {
    enumerable: false,
    value: SUBJECT,
  });

  assert.equal(extract(input, EXPECTED), null);
});

test("unrelated message content is not returned", () => {
  const input = payload();

  input.body = {
    data: "private-body-content",
  };

  input.parts = [
    {
      filename: "private-attachment",
    },
  ];

  const result = extract(input, EXPECTED);

  assert.ok(result);

  const serialized = JSON.stringify(result);

  assert.ok(!serialized.includes("private-body-content"));
  assert.ok(!serialized.includes("private-attachment"));
  assert.ok(!serialized.includes("member@example.test"));
});

test("subject extraction grants no persistence authority", () => {
  const result = extract(payload(), EXPECTED);

  assert.ok(result);

  for (const field of [
    "persistenceAuthorized",
    "commitConfirmed",
    "mailboxReadAuthorized",
  ]) {
    assert.equal(
      Object.prototype.hasOwnProperty.call(result, field),
      false
    );
  }
});
