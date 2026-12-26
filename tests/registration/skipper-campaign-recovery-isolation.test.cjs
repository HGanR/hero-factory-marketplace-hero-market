const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const dir = path.resolve(
  __dirname,
  "../../src/lib/executive-agent"
);

const read = name =>
  fs.readFileSync(path.join(dir, name), "utf8");

const evidence = read(
  "skipper-commercial-recovery-evidence.ts"
);

const recovery = read(
  "skipper-commercial-registration-recovery.ts"
);

const ownership = read(
  "skipper-registration-outreach-ownership.ts"
);

const registrationStart = evidence.indexOf(
  "FROM skipper_registration_outreach_queue q"
);

const replyStart = evidence.indexOf(
  "FROM skipper_incoming_reply_queue q"
);

const registrationQuery = evidence.slice(
  registrationStart,
  replyStart
);

const replyQuery = evidence.slice(
  replyStart,
  evidence.indexOf(
    "const [result] = await db.execute",
    replyStart
  )
);

test("registration recovery query exists", () => {
  assert.ok(registrationStart >= 0);
  assert.ok(replyStart > registrationStart);
});

test("legacy evidence excludes campaign ownership", () => {
  assert.match(
    registrationQuery,
    /AND q\.campaignRequestId IS NULL/
  );
});

test("legacy evidence retains exact member ownership", () => {
  assert.match(
    registrationQuery,
    /WHERE q\.memberId = \$\{target\.memberId\}/
  );
});

test("legacy evidence retains exact claim ownership", () => {
  assert.match(
    registrationQuery,
    /AND BINARY q\.claimId = \$\{target\.claimId\}/
  );
});

test("legacy evidence retains unique-row boundary", () => {
  assert.match(registrationQuery, /LIMIT 2/);
});

test("incoming reply recovery is not campaign filtered", () => {
  assert.ok(replyQuery.length > 0);
  assert.doesNotMatch(replyQuery, /campaignRequestId/);
});

test("legacy recovery mutation excludes campaign ownership", () => {
  assert.match(
    recovery,
    /AND q\.campaignRequestId IS NULL/
  );
});

test("legacy recovery only corrects reviewed records", () => {
  assert.match(
    recovery,
    /AND q\.status = 'review'/
  );
});

test("legacy recovery requires confirmed notification", () => {
  assert.match(
    recovery,
    /AND e\.status = 'SENT'/
  );
});

test("legacy recovery requires legacy authorization metadata", () => {
  assert.match(
    recovery,
    /'standing_registration'/
  );
});

test("legacy recovery requires exactly one affected row", () => {
  assert.match(
    recovery,
    /if \(affectedRows !== 1\)/
  );
});

test("legacy recovery cannot authorize automatic retry", () => {
  assert.match(
    recovery,
    /automaticRetryAllowed: false/
  );

  assert.doesNotMatch(
    recovery,
    /automaticRetryAllowed:\s*true/
  );
});

test("legacy recovery cannot release ownership", () => {
  assert.match(recovery, /ownershipReleased: false/);

  assert.doesNotMatch(
    recovery,
    /ownershipReleased:\s*true/
  );
});

test("legacy recovery cannot transmit messages", () => {
  assert.doesNotMatch(
    recovery,
    /\bfetch\s*\(|executeAutomaticSkipperRegistration/
  );

  assert.match(recovery, /messagesSent: 0/);
});

test("legacy review excludes campaign ownership", () => {
  const start = ownership.indexOf(
    "export async function reviewOwnedSkipperRegistrationClaim"
  );

  const end = ownership.indexOf(
    "export async function finalizeOwnedSkipperRegistrationClaim"
  );

  assert.ok(start >= 0 && end > start);

  assert.match(
    ownership.slice(start, end),
    /AND campaignRequestId IS NULL/
  );
});

test("legacy finalization excludes campaign ownership", () => {
  const start = ownership.indexOf(
    "export async function finalizeOwnedSkipperRegistrationClaim"
  );

  assert.ok(start >= 0);

  assert.match(
    ownership.slice(start),
    /AND q\.campaignRequestId IS NULL/
  );
});
