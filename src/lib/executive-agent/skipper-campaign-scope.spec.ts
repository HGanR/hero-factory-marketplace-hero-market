import test from "node:test";
import assert from "node:assert/strict";

import {
  isSkipperCampaignAudience,
  isSkipperCampaignDuration,
  validateSkipperCampaignScope
} from "./skipper-campaign-scope";

test("recognizes explicit campaign audiences", () => {
  assert.equal(
    isSkipperCampaignAudience("pending_accounts"), true
  );
  assert.equal(
    isSkipperCampaignAudience("future_enrollments"), true
  );
});

test("rejects unspecified or unrestricted audiences", () => {
  for (const value of [
    undefined, null, "", "all", "everyone",
    "approved_accounts", "*"
  ]) {
    assert.equal(isSkipperCampaignAudience(value), false);
  }
});

test("supports executive-selected campaign durations", () => {
  for (const hours of [1, 24, 48, 72, 168, 720]) {
    assert.equal(isSkipperCampaignDuration(hours), true);
  }
});

test("rejects invalid or unlimited durations", () => {
  for (const hours of [
    0, -1, 721, Infinity, NaN, 1.5, "72", null
  ]) {
    assert.equal(isSkipperCampaignDuration(hours), false);
  }
});

test("accepts explicit pending account campaign scope", () => {
  assert.equal(validateSkipperCampaignScope({
    audience: "pending_accounts",
    durationHours: 72,
    replies: true,
    notify: true
  }), true);
});

test("rejects incomplete campaign authorization", () => {
  assert.equal(validateSkipperCampaignScope({
    audience: "pending_accounts",
    durationHours: 72
  }), false);
});

test("rejects nonboolean correspondence permissions", () => {
  assert.equal(validateSkipperCampaignScope({
    audience: "pending_accounts",
    durationHours: 72,
    replies: "true",
    notify: true
  }), false);
});
