import assert from "node:assert/strict";
import { test } from "node:test";
import {
  resolveSkipperOutreachProposal,
} from "./skipper-outreach-proposal";

type Db = Parameters<typeof resolveSkipperOutreachProposal>[0];

const email = "member@example.com";
const prompt = `Prepare an introductory email to ${email}`;

const payload = {
  recipientEmail: email,
  subject: "Introduction from SKIPPER",
  bodyText: "What are your goals and how can I assist?",
  purpose: "initial_outreach",
};

const member = { id: 42, email };

function mockDb(rows: unknown[]): Db {
  return {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => rows,
        }),
      }),
    }),
  } as unknown as Db;
}

test("resolves registered member and validates draft", async () => {
  const result = await resolveSkipperOutreachProposal(
    mockDb([member]), prompt, payload
  );

  assert.equal(result.ok, true);

  if (result.ok) {
    assert.equal(result.payload.memberId, 42);
    assert.equal(result.payload.recipientEmail, email);
    assert.equal(result.payload.bodyText, payload.bodyText);
  }
});

test("rejects substituted recipient", async () => {
  const result = await resolveSkipperOutreachProposal(
    mockDb([member]), prompt,
    { ...payload, recipientEmail: "other@example.com" }
  );

  assert.equal(result.ok, false);
});

test("rejects unregistered recipient", async () => {
  const result = await resolveSkipperOutreachProposal(
    mockDb([]), prompt, payload
  );

  assert.equal(result.ok, false);
});

test("rejects ambiguous member records", async () => {
  const result = await resolveSkipperOutreachProposal(
    mockDb([member, { ...member, id: 43 }]),
    prompt, payload
  );

  assert.equal(result.ok, false);
});

test("rejects multiple requested recipients", async () => {
  const result = await resolveSkipperOutreachProposal(
    mockDb([member]),
    `${prompt} and other@example.com`,
    payload
  );

  assert.equal(result.ok, false);
});

test("rejects missing explicit recipient", async () => {
  const result = await resolveSkipperOutreachProposal(
    mockDb([member]), "Prepare an email", payload
  );

  assert.equal(result.ok, false);
});

test("rejects empty message body", async () => {
  const result = await resolveSkipperOutreachProposal(
    mockDb([member]), prompt,
    { ...payload, bodyText: "" }
  );

  assert.equal(result.ok, false);
});

test("rejects subject header injection", async () => {
  const result = await resolveSkipperOutreachProposal(
    mockDb([member]), prompt,
    { ...payload, subject: "Hello\r\nBcc: other@example.com" }
  );

  assert.equal(result.ok, false);
});

test("rejects invalid correspondence purpose", async () => {
  const result = await resolveSkipperOutreachProposal(
    mockDb([member]), prompt,
    { ...payload, purpose: "bulk_campaign" }
  );

  assert.equal(result.ok, false);
});

test("ignores fabricated AI member identifier", async () => {
  const result = await resolveSkipperOutreachProposal(
    mockDb([member]), prompt,
    { ...payload, memberId: 999 }
  );

  assert.equal(result.ok, true);

  if (result.ok) {
    assert.equal(result.payload.memberId, 42);
  }
});

test("rejects invalid database member identifier", async () => {
  const result = await resolveSkipperOutreachProposal(
    mockDb([{ ...member, id: -1 }]),
    prompt, payload
  );

  assert.equal(result.ok, false);
});
