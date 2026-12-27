const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const DIR = "src/lib/executive-agent";

const SOURCE =
  DIR + "/skipper-campaign-message-identity.ts";

function load(file, dependencies = {}) {
  const result = ts.transpileModule(
    fs.readFileSync(file, "utf8"),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    }
  );

  const module = { exports: {} };

  vm.runInNewContext(result.outputText, {
    module,
    exports: module.exports,
    require(name) {
      if (name === "server-only") return {};
      if (name === "node:crypto") {
        return {
          createHash: require("node:crypto").createHash,
        };
      }

      if (
        Object.prototype.hasOwnProperty.call(
          dependencies, name
        )
      ) return dependencies[name];

      throw new Error("Unexpected import: " + name);
    },
  }, {
    filename: file,
  });

  return module.exports;
}

const identity = load(
  DIR + "/skipper-correspondence-identity.ts"
);

const subjectExtractor = load(
  DIR + "/skipper-campaign-message-subject.ts"
);

const {
  validateSkipperCampaignMessageIdentity: validate,
} = load(SOURCE, {
  "./skipper-campaign-message-subject": subjectExtractor,
  "./skipper-correspondence-identity": identity,
});

const ACCEPTED = 1800000000000;
const RECEIVED = ACCEPTED + 1000;

const RECIPIENT = "member@example.test";
const MAILBOX = "skipper@example.test";

const RESERVATION = "skipper-" + "a".repeat(64);

function expected(overrides = {}) {
  return Object.freeze({
    reservationId: RESERVATION,
    registrationAttemptId:
      "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    registrationClaimId:
      "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    outreachRunId:
      "44444444-4444-4444-8444-444444444444",
    campaignRequestId:
      "22222222-2222-4222-8222-222222222222",
    authorityGeneration:
      "11111111-1111-4111-8111-111111111111",
    authorizedBy: 1,
    memberId: 101,
    recipientEmail: RECIPIENT,
    providerMessageId: "original101",
    providerThreadId: "thread101",
    providerAcceptedAtMs: ACCEPTED,
    ...overrides,
  });
}

function candidate(overrides = {}) {
  return Object.freeze({
    messageId: "reply101",
    threadId: "thread101",
    internalDateMs: RECEIVED,
    labels: Object.freeze(["INBOX", "UNREAD"]),
    ...overrides,
  });
}

function metadata(overrides = {}) {
  return Object.freeze({
    reservationId: RESERVATION,
    providerThreadId: "thread101",
    originalProviderMessageId: "original101",
    originalMessageVerified: true,
    incomingCandidates:
      Object.freeze([candidate()]),
    metadataOnly: true,
    senderIdentityVerified: false,
    contentReadAuthorized: false,
    replyAuthorized: false,
    notificationAuthorized: false,
    transmissionAuthorized: false,
    ownershipReleaseAllowed: false,
    ...overrides,
  });
}

function headers() {
  return [
    {
      name: "From",
      value: "Registered Member <" + RECIPIENT + ">",
    },
    {
      name: "To",
      value: MAILBOX,
    },
    {
      name: "Message-ID",
      value: "<reply101@example.test>",
    },
    {
      name: "Subject",
      value: "Re: Registration assistance",
    },
  ];
}

function message(
  customHeaders = headers(),
  overrides = {}
) {
  return {
    id: "reply101",
    threadId: "thread101",
    internalDate: String(RECEIVED),
    labelIds: ["INBOX", "UNREAD"],
    payload: {
      headers: customHeaders,
    },
    ...overrides,
  };
}

function inspect(
  input = message(),
  thread = expected(),
  evidence = metadata(),
  messageId = "reply101",
  mailbox = MAILBOX
) {
  return validate(
    input,
    thread,
    evidence,
    messageId,
    mailbox
  );
}

function replaceHeader(name, value) {
  return headers().map(header =>
    header.name.toLowerCase() === name.toLowerCase()
      ? { name, value }
      : header
  );
}

function removeHeader(name) {
  return headers().filter(header =>
    header.name.toLowerCase() !== name.toLowerCase()
  );
}

function appendHeader(name, value) {
  return [...headers(), { name, value }];
}

test("valid campaign message returns restricted identity evidence", () => {
  const result = inspect();

  assert.ok(result);
  assert.equal(result.memberId, 101);
  assert.equal(result.reservationId, RESERVATION);
  assert.equal(result.providerMessageId, "reply101");
  assert.equal(result.providerThreadId, "thread101");
  assert.equal(result.internalDateMs, RECEIVED);
  assert.equal(result.senderEmail, RECIPIENT);
  assert.equal(result.recipientMailbox, MAILBOX);
  assert.equal(
    result.internetMessageId,
    "<reply101@example.test>"
  );
  assert.equal(result.senderAddressMatched, true);
  assert.equal(result.recipientMailboxMatched, true);
  assert.equal(result.conversationMatched, true);
  assert.equal(result.automatedResponseExcluded, true);
  assert.equal(result.metadataOnly, true);
  assert.ok(Object.isFrozen(result));
});

test("identity evidence grants no operational authority", () => {
  const result = inspect();

  assert.ok(result);

  for (const field of [
    "senderIdentityVerified",
    "cryptographicAuthenticationVerified",
    "contentReadAuthorized",
    "replyAuthorized",
    "notificationAuthorized",
    "transmissionAuthorized",
    "ownershipReleaseAllowed",
  ]) {
    assert.equal(result[field], false, field);
  }
});

test("fabricated authentication headers do not authenticate sender", () => {
  const result = inspect(message([
    ...headers(),
    {
      name: "Authentication-Results",
      value:
        "mx.google.com; dkim=pass; spf=pass; dmarc=pass",
    },
    {
      name: "Received-SPF",
      value: "pass",
    },
    {
      name: "ARC-Authentication-Results",
      value: "i=1; mx.google.com; dmarc=pass",
    },
  ]));

  assert.ok(result);
  assert.equal(result.senderAddressMatched, true);
  assert.equal(result.senderIdentityVerified, false);
  assert.equal(
    result.cryptographicAuthenticationVerified,
    false
  );
});

test("message body and subject do not escape evidence", () => {
  const input = message();

  input.snippet = "private correspondence";

  input.payload.body = {
    data: "private-body",
  };

  input.payload.parts = [
    {
      body: {
        data: "private-attachment",
      },
    },
  ];

  const result = inspect(input);

  assert.ok(result);

  for (const field of [
    "body",
    "bodyText",
    "payload",
    "headers",
    "subject",
    "snippet",
    "parts",
  ]) {
    assert.equal(
      Object.prototype.hasOwnProperty.call(result, field),
      false
    );
  }
});

test("case-insensitive header names and addresses", () => {
  const input = message(
    headers().map(header => ({
      name: header.name.toUpperCase(),
      value: header.value.toUpperCase(),
    }))
  );

  assert.ok(inspect(input));
});

test("matching Reply-To and Sender are accepted", () => {
  assert.ok(inspect(message([
    ...headers(),
    { name: "Reply-To", value: RECIPIENT },
    { name: "Sender", value: RECIPIENT },
  ])));
});

test("matching mailbox in Cc is accepted", () => {
  assert.ok(inspect(message([
    ...replaceHeader("To", "other@example.test"),
    { name: "Cc", value: MAILBOX },
  ])));
});

test("matching Delivered-To is accepted", () => {
  assert.ok(inspect(message(
    appendHeader("Delivered-To", MAILBOX)
  )));
});

test("explicit non-automated submission is accepted", () => {
  assert.ok(inspect(message(
    appendHeader("Auto-Submitted", "no")
  )));
});

test("valid reference headers are accepted", () => {
  assert.ok(inspect(message([
    ...headers(),
    {
      name: "References",
      value: "<original@example.test>",
    },
    {
      name: "In-Reply-To",
      value: "<original@example.test>",
    },
  ])));
});

for (const value of [
  "attacker@example.test",
  "attacker@example.test <" + RECIPIENT + ">",
  "Member, Other <" + RECIPIENT + ">",
  "Member (comment) <" + RECIPIENT + ">",
  "Group: " + RECIPIENT + ";",
  RECIPIENT + ",attacker@example.test",
  RECIPIENT + "\r\nBcc: attacker@example.test",
  "Member <" + RECIPIENT + "> trailing",
  "",
]) {
  test("reject invalid From: " + JSON.stringify(value), () => {
    assert.equal(
      inspect(message(replaceHeader("From", value))),
      null
    );
  });
}

for (const name of [
  "From",
  "To",
  "Message-ID",
  "Subject",
]) {
  test("reject missing " + name, () => {
    assert.equal(
      inspect(message(removeHeader(name))),
      null
    );
  });
}

for (const name of [
  "From",
  "To",
  "Message-ID",
  "Subject",
]) {
  test("reject duplicate " + name, () => {
    const original = headers().find(
      header => header.name === name
    );

    assert.equal(
      inspect(message([
        ...headers(),
        {
          name: name.toLowerCase(),
          value: original.value,
        },
      ])),
      null
    );
  });
}

for (const name of ["Reply-To", "Sender"]) {
  test("reject redirected " + name, () => {
    assert.equal(
      inspect(message(
        appendHeader(name, "attacker@example.test")
      )),
      null
    );
  });

  test("reject duplicate " + name, () => {
    assert.equal(
      inspect(message([
        ...headers(),
        { name, value: RECIPIENT },
        { name, value: RECIPIENT },
      ])),
      null
    );
  });
}

for (const value of [
  "unrelated@example.test",
  MAILBOX + ",other@example.test",
  "other@example.test <" + MAILBOX + ">",
  "Group: " + MAILBOX + ";",
  "",
]) {
  test("reject invalid To: " + JSON.stringify(value), () => {
    assert.equal(
      inspect(message(replaceHeader("To", value))),
      null
    );
  });
}

test("reject ambiguous Cc list", () => {
  assert.equal(
    inspect(message(
      appendHeader(
        "Cc",
        "other@example.test,third@example.test"
      )
    )),
    null
  );
});

test("reject duplicate Cc", () => {
  assert.equal(
    inspect(message([
      ...headers(),
      { name: "Cc", value: MAILBOX },
      { name: "Cc", value: MAILBOX },
    ])),
    null
  );
});

test("reject conflicting Delivered-To", () => {
  assert.equal(
    inspect(message(
      appendHeader(
        "Delivered-To",
        "other@example.test"
      )
    )),
    null
  );
});

test("reject duplicate Delivered-To", () => {
  assert.equal(
    inspect(message([
      ...headers(),
      { name: "Delivered-To", value: MAILBOX },
      { name: "Delivered-To", value: MAILBOX },
    ])),
    null
  );
});

for (const [name, value] of [
  ["Auto-Submitted", "auto-replied"],
  ["Auto-Submitted", "auto-generated"],
  ["Auto-Submitted", "unknown"],
  ["Precedence", "bulk"],
  ["Precedence", "list"],
  ["Precedence", "junk"],
  ["List-Id", "newsletter.example.test"],
  ["List-Unsubscribe", "unsubscribe"],
  ["X-Autoreply", "yes"],
  ["X-Autorespond", "yes"],
  ["X-Auto-Response-Suppress", "All"],
  ["X-Failed-Recipients", RECIPIENT],
  ["Return-Path", "<>"],
  ["Return-Path", ""],
  ["Resent-From", RECIPIENT],
  ["Resent-Sender", RECIPIENT],
  ["Resent-To", MAILBOX],
  ["Resent-Cc", MAILBOX],
  ["Resent-Bcc", MAILBOX],
]) {
  test("reject automated or redirected header: " + name + "=" + value, () => {
    assert.equal(
      inspect(message(appendHeader(name, value))),
      null
    );
  });
}

for (const [name, value] of [
  ["Auto-Submitted", "no"],
  ["Precedence", "normal"],
  ["Return-Path", "<member@example.test>"],
  ["References", "<original@example.test>"],
  ["In-Reply-To", "<original@example.test>"],
]) {
  test("reject duplicate optional header: " + name, () => {
    assert.equal(
      inspect(message([
        ...headers(),
        { name, value },
        { name, value },
      ])),
      null
    );
  });
}

for (const value of [
  "",
  "missing-brackets@example.test",
  "<invalid id>",
  "<nested<id>>",
  "<line\nbreak>",
  "<" + "a".repeat(251) + ">",
]) {
  test("reject malformed Message-ID: " + JSON.stringify(value).slice(0, 60), () => {
    assert.equal(
      inspect(message(
        replaceHeader("Message-ID", value)
      )),
      null
    );
  });
}

for (const value of [
  "",
  "   ",
  "x".repeat(999),
  "Subject\r\nInjected",
]) {
  test("reject malformed Subject: " + JSON.stringify(value).slice(0, 60), () => {
    assert.equal(
      inspect(message(
        replaceHeader("Subject", value)
      )),
      null
    );
  });
}

for (const [name, value] of [
  ["References", "invalid"],
  ["References", ""],
  ["References", "<valid@example.test> invalid"],
  ["References", Array(101).fill("<a@b.test>").join(" ")],
  ["In-Reply-To", "invalid"],
  ["In-Reply-To", "<one@b.test> <two@b.test>"],
]) {
  test("reject malformed reference header: " + name + " " + value.slice(0, 60), () => {
    assert.equal(
      inspect(message(appendHeader(name, value))),
      null
    );
  });
}

for (const overrides of [
  { id: "substituted" },
  { threadId: "unrelated" },
  { internalDate: String(RECEIVED + 1) },
  { internalDate: RECEIVED },
  { internalDate: "invalid" },
  { labelIds: null },
  { labelIds: ["INBOX"] },
  { labelIds: ["INBOX", "INBOX"] },
  { labelIds: ["INBOX", "SENT"] },
  { labelIds: ["INBOX", "DRAFT"] },
  { labelIds: ["INBOX", "SPAM"] },
  { labelIds: ["INBOX", "TRASH"] },
  { payload: null },
  { payload: { headers: [] } },
  { payload: { headers: "invalid" } },
]) {
  test("reject substituted provider metadata: " + JSON.stringify(overrides), () => {
    assert.equal(
      inspect(message(headers(), overrides)),
      null
    );
  });
}

test("label ordering does not alter identity consistency", () => {
  assert.ok(inspect(message(headers(), {
    labelIds: ["UNREAD", "INBOX"],
  })));
});

for (const overrides of [
  { reservationId: "invalid" },
  { providerThreadId: "../other" },
  { providerMessageId: "invalid/message" },
  { recipientEmail: "MEMBER@example.test" },
  { recipientEmail: "invalid" },
  { memberId: 0 },
  { memberId: -1 },
  { memberId: 1.5 },
  { campaignRequestId: "" },
  { authorityGeneration: "" },
  { providerAcceptedAtMs: 0 },
  { providerAcceptedAtMs: RECEIVED },
]) {
  test("reject invalid persisted conversation: " + JSON.stringify(overrides), () => {
    assert.equal(
      inspect(message(), expected(overrides)),
      null
    );
  });
}

for (const overrides of [
  { reservationId: "different" },
  { providerThreadId: "different" },
  { originalProviderMessageId: "different" },
  { originalMessageVerified: false },
  { metadataOnly: false },
  { senderIdentityVerified: true },
  { contentReadAuthorized: true },
  { replyAuthorized: true },
  { notificationAuthorized: true },
  { transmissionAuthorized: true },
  { ownershipReleaseAllowed: true },
  { incomingCandidates: Object.freeze([]) },
  { incomingCandidates: [candidate()] },
  {
    incomingCandidates: Object.freeze([
      candidate(), candidate(),
    ]),
  },
  {
    incomingCandidates: Object.freeze(
      Array(251).fill(candidate())
    ),
  },
]) {
  test("reject invalid conversation evidence: " + Object.keys(overrides).join(",") + " " + JSON.stringify(overrides).slice(0, 100), () => {
    assert.equal(
      inspect(
        message(),
        expected(),
        metadata(overrides)
      ),
      null
    );
  });
}

for (const overrides of [
  { threadId: "unrelated" },
  { internalDateMs: ACCEPTED },
  { internalDateMs: ACCEPTED - 1 },
  { internalDateMs: NaN },
  { labels: ["INBOX", "UNREAD"] },
  { labels: Object.freeze(["INBOX", "INBOX"]) },
  { labels: Object.freeze(["INBOX", "SENT"]) },
  { labels: Object.freeze(["INBOX", "DRAFT"]) },
  { labels: Object.freeze(["INBOX", "SPAM"]) },
  { labels: Object.freeze(["INBOX", "TRASH"]) },
  { labels: Object.freeze(["INBOX", "invalid/label"]) },
]) {
  test("reject invalid candidate evidence: " + JSON.stringify(overrides), () => {
    assert.equal(
      inspect(
        message(),
        expected(),
        metadata({
          incomingCandidates: Object.freeze([
            candidate(overrides),
          ]),
        })
      ),
      null
    );
  });
}

for (const mailbox of [
  "",
  "invalid",
  "SKIPPER@example.test",
  RECIPIENT,
  "unrelated@example.test",
]) {
  test("reject invalid configured mailbox: " + mailbox, () => {
    assert.equal(
      inspect(
        message(),
        expected(),
        metadata(),
        "reply101",
        mailbox
      ),
      null
    );
  });
}

for (const messageId of [
  "",
  "original101",
  "unknown101",
  "../other",
]) {
  test("reject invalid candidate selection: " + messageId, () => {
    assert.equal(
      inspect(
        message(),
        expected(),
        metadata(),
        messageId
      ),
      null
    );
  });
}

test("reject unfrozen persisted conversation", () => {
  assert.equal(
    inspect(message(), { ...expected() }),
    null
  );
});

test("reject unfrozen conversation metadata", () => {
  assert.equal(
    inspect(
      message(),
      expected(),
      { ...metadata() }
    ),
    null
  );
});

test("reject unfrozen incoming candidate", () => {
  assert.equal(
    inspect(
      message(),
      expected(),
      metadata({
        incomingCandidates: Object.freeze([
          { ...candidate() },
        ]),
      })
    ),
    null
  );
});

for (const value of [
  null,
  undefined,
  123,
  "invalid",
  [],
]) {
  test("reject malformed provider message: " + String(value), () => {
    assert.equal(
      validate(
        value,
        expected(),
        metadata(),
        "reply101",
        MAILBOX
      ),
      null
    );
  });
}

for (const header of [
  null,
  {},
  { name: 123, value: "invalid" },
  { name: "Invalid Header", value: "value" },
  { name: "X-Test", value: 123 },
  { name: "X-Test", value: "x".repeat(8193) },
  { name: "X-Test", value: "value\u0000" },
]) {
  test("reject malformed header: " + JSON.stringify(header).slice(0, 80), () => {
    assert.equal(
      inspect(message([...headers(), header])),
      null
    );
  });
}

test("reject excessive header count", () => {
  assert.equal(
    inspect(message([
      ...headers(),
      ...Array.from({ length: 97 }, (_, index) => ({
        name: "X-Test-" + index,
        value: "value",
      })),
    ])),
    null
  );
});

test("receipt remains unchanged after caller mutation", () => {
  const input = message();

  const result = inspect(input);

  assert.ok(result);

  input.id = "substituted";
  input.payload.headers[0].value =
    "attacker@example.test";

  assert.equal(result.providerMessageId, "reply101");
  assert.equal(result.senderEmail, RECIPIENT);
});

test("source excludes operational capabilities", () => {
  const source = fs.readFileSync(SOURCE, "utf8");

  assert.doesNotMatch(
    source,
    /fetch\(|gmail\.googleapis|getValidSkipperGoogleAccessToken|withSkipperCorrespondenceDb|messages\/send|process\.env/
  );
});

test("subject digest uses canonical versioned namespace", () => {
  const input = message();

  const subject = input.payload.headers.find(
    header => header.name.toLowerCase() === "subject"
  ).value;

  const result = inspect(input);

  assert.ok(result);

  const expected = require("node:crypto")
    .createHash("sha256")
    .update(
      JSON.stringify([
        "skipper-campaign-message-subject-v1",
        subject,
      ]),
      "utf8"
    )
    .digest("hex");

  assert.equal(result.subjectDigest, expected);
  assert.match(result.subjectDigest, /^[a-f0-9]{64}$/);
});

test("identical subjects produce identical digests", () => {
  const first = inspect(message());
  const second = inspect(message());

  assert.ok(first);
  assert.ok(second);

  assert.equal(
    first.subjectDigest,
    second.subjectDigest
  );
});

test("substituted subject changes identity digest", () => {
  const first = inspect(message());

  const changed = message();

  changed.payload.headers = replaceHeader(
    "Subject",
    "Substituted correspondence subject"
  );

  const second = inspect(changed);

  assert.ok(first);
  assert.ok(second);

  assert.notEqual(
    first.subjectDigest,
    second.subjectDigest
  );

  assert.equal(
    first.providerMessageId,
    second.providerMessageId
  );

  assert.equal(
    first.providerThreadId,
    second.providerThreadId
  );
});

test("subject whitespace is bound without normalization", () => {
  const first = message();
  const second = message();

  first.payload.headers = replaceHeader(
    "Subject", "Account inquiry"
  );

  second.payload.headers = replaceHeader(
    "Subject", "Account inquiry "
  );

  const a = inspect(first);
  const b = inspect(second);

  assert.ok(a);
  assert.ok(b);

  assert.notEqual(a.subjectDigest, b.subjectDigest);
});

test("subject case is bound without normalization", () => {
  const first = message();
  const second = message();

  first.payload.headers = replaceHeader(
    "Subject", "Account Inquiry"
  );

  second.payload.headers = replaceHeader(
    "Subject", "account inquiry"
  );

  const a = inspect(first);
  const b = inspect(second);

  assert.ok(a);
  assert.ok(b);

  assert.notEqual(a.subjectDigest, b.subjectDigest);
});

test("unicode subject is bound using canonical UTF-8", () => {
  const input = message();

  const subject = "Account inquiry — café";

  input.payload.headers = replaceHeader(
    "Subject", subject
  );

  const result = inspect(input);

  assert.ok(result);

  const expected = require("node:crypto")
    .createHash("sha256")
    .update(
      JSON.stringify([
        "skipper-campaign-message-subject-v1",
        subject,
      ]),
      "utf8"
    )
    .digest("hex");

  assert.equal(result.subjectDigest, expected);
});

test("subject digest does not expose plaintext subject", () => {
  const input = message();

  const subject =
    "Private synthetic correspondence subject";

  input.payload.headers = replaceHeader(
    "Subject", subject
  );

  const result = inspect(input);

  assert.ok(result);
  assert.ok(Object.isFrozen(result));

  assert.equal(
    Object.prototype.hasOwnProperty.call(
      result, "subject"
    ),
    false
  );

  assert.ok(
    !JSON.stringify(result).includes(subject)
  );

  assert.equal(result.replyAuthorized, false);
  assert.equal(result.notificationAuthorized, false);
  assert.equal(result.transmissionAuthorized, false);
  assert.equal(
    result.cryptographicAuthenticationVerified,
    false
  );
});
