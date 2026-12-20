import assert from "node:assert/strict";
import { test } from "node:test";
import { findLandingStudioPlacement, landingTownHref, parseLandingDestination } from "./landing-destination";
import { LANDING_SERVICE_DETAILS } from "../../components/landing/landing-service-details";
import { SPATIAL_BUILDINGS } from "../../components/landing/spatial-building-registry";

test("all 14 current landing services have educational copy", () => {
  assert.equal(Object.keys(LANDING_SERVICE_DETAILS).length, 14);
  for (const [name, detail] of Object.entries(LANDING_SERVICE_DETAILS)) {
    assert.ok(detail.overview && detail.audience && detail.benefit, name);
    assert.equal(detail.useCases.length, 3, name);
  }
});
test("only supported building routes are allowed", () => {
  assert.equal(landingTownHref("Recording Studio"), "/troo-town?destination=recording-studio");
  assert.equal(landingTownHref("AI Agent Studio"), "/troo-town?destination=ai-agent-studio");
  assert.equal(landingTownHref("Hosting & Virtual Events"), "/troo-town?destination=stadium");
  for (const service of ["NFT Studio & Digital Assets", "Seal Maker Studio", "Digital Trust & Smart Trust OS", "Sovereign ID", "Financial Readiness", "Education & Community", "YouTube"]) {
    assert.equal(landingTownHref(service), null, service);
  }
  for (const value of [null, "", "https://unknown.invalid", "../admin", "NFT Studio", "constructor"]) {
    assert.equal(parseLandingDestination(value), null);
  }
});
test("resolve studio from the saved placement and preserve its transform", () => {
  const recording = {glbUrl: SPATIAL_BUILDINGS["Recording Studio"].modelUrl + "?v=1", position: [7, 0, 12], scale: 1.4, rotationY: 0.8};
  const studio = {glbUrl: SPATIAL_BUILDINGS["AI Agent Studio"].modelUrl, position: [-2, 0, -5], scale: 1, rotationY: 0};
  assert.equal(findLandingStudioPlacement("recording-studio", [recording, studio]), recording);
  assert.equal(findLandingStudioPlacement("ai-agent-studio", [recording, studio]), studio);
  assert.equal(findLandingStudioPlacement("recording-studio", [studio]), null);
  assert.equal(findLandingStudioPlacement("recording-studio", [recording, {...recording}]), null);
});
