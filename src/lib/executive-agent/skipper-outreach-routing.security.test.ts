import assert from "node:assert/strict";
import { test } from "node:test";
import {
  filterSkipperCorrespondenceActions,
} from "./skipper-outreach-routing";

const email = { action: "sendMemberOutreachEmail" };
const todo = { action: "createTodo" };
const campaign = { action: "triggerCampaignSync" };

const prompt = "Prepare an introductory email to member@example.com";

test("routes explicit email request to correspondence", () => {
  assert.deepEqual(
    filterSkipperCorrespondenceActions(prompt, [email]),
    [email]
  );
});

test("suppresses unrelated write actions", () => {
  assert.deepEqual(
    filterSkipperCorrespondenceActions(
      prompt, [email, todo, campaign]
    ),
    [email]
  );
});

test("prevents CRM fallback for email requests", () => {
  assert.deepEqual(
    filterSkipperCorrespondenceActions(prompt, [todo]),
    []
  );
});

test("rejects multiple correspondence proposals", () => {
  assert.deepEqual(
    filterSkipperCorrespondenceActions(prompt, [email, email]),
    []
  );
});

test("blocks unsolicited correspondence", () => {
  assert.deepEqual(
    filterSkipperCorrespondenceActions(
      "Review campaign performance", [email]
    ),
    []
  );
});

test("preserves unrelated operational workflows", () => {
  assert.deepEqual(
    filterSkipperCorrespondenceActions(
      "Create a client task", [todo, email]
    ),
    [todo]
  );
});

test("recognizes uppercase email commands", () => {
  assert.deepEqual(
    filterSkipperCorrespondenceActions(
      "DRAFT AN EMAIL", [email]
    ),
    [email]
  );
});

test("does not convert email reporting into outreach", () => {
  assert.deepEqual(
    filterSkipperCorrespondenceActions(
      "Show my email delivery statistics", [email]
    ),
    []
  );
});
