import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  formatWorkforceReport,
} from "./workforce-report";

import type {
  ExecutiveWorkforceIntelligence,
} from "./workforce-intelligence-reader";

import {
  buildWorkforceRegistry,
} from "./workforce-registry";

import {
  resolveWorkforceAssets,
} from "./workforce-assets";

function fixture(
  unavailable = false
): ExecutiveWorkforceIntelligence {
  const registry = buildWorkforceRegistry({
    ownerUserId: 1,
    agents: [
      {
        id: "agent-a",
        userId: 1,
        name: "Example Agent A",
        description: null,
        status: "active",
        agentRuntimeType: "general",
      },
      {
        id: "agent-b",
        userId: 1,
        name: "Example Agent B",
        description: null,
        status: "draft",
        agentRuntimeType: "general",
      },
    ],
    bindings: unavailable ? null : [
      {
        id: "binding-a",
        userId: 1,
        agentId: "agent-a",
        worldId: "world-a",
        buildingId: "building-a",
      },
    ],
  });

  return {
    version: "1.0.0",
    readOnly: true,
    accessScope: "authenticated-owner",
    townSourceStatus: "environment-restricted",
    workforce: {
      ...registry,
      visualAssets: registry.agents.map(agent =>
        resolveWorkforceAssets({
          ownerUserId: 1,
          agentId: agent.id,
          profiles: [
            {
              agentId: "agent-a",
              userId: 1,
              hasProfileImage: true,
            },
          ],
          characters: null,
        })
      ),
    },
    town: null,
  };
}

describe("SKIPPER source-grounded workforce reporting", () => {
  it("reports registered agent totals", () => {
    assert.match(
      formatWorkforceReport(fixture()),
      /Registered AI agents: 2/
    );
  });

  it("reports existing agent identities", () => {
    const report = formatWorkforceReport(fixture());

    assert.match(report, /Example Agent A/);
    assert.match(report, /Example Agent B/);
  });

  it("reports recorded assignment counts", () => {
    const report = formatWorkforceReport(fixture());

    assert.match(report, /with building bindings: 1/);
    assert.match(report, /without building bindings: 1/);
  });

  it("identifies agents without recorded bindings", () => {
    assert.match(
      formatWorkforceReport(fixture(), "Show unassigned agents"),
      /without recorded bindings: Example Agent B/
    );
  });

  it("preserves unavailable assignment counts", () => {
    const report = formatWorkforceReport(fixture(true));

    assert.match(report, /with building bindings: unknown/);
    assert.match(report, /without building bindings: unknown/);
  });

  it("does not fabricate unassigned agent names", () => {
    assert.doesNotMatch(
      formatWorkforceReport(fixture(true)),
      /Agents without recorded bindings:/
    );
  });

  it("distinguishes available and missing image metadata", () => {
    assert.match(
      formatWorkforceReport(fixture(), "Show profile images"),
      /Profile image metadata: 1 available, 1 missing, 0 unknown/
    );
  });

  it("identifies missing image metadata by name", () => {
    assert.match(
      formatWorkforceReport(fixture(), "Show profile images"),
      /Profile image metadata missing for: Example Agent B/
    );
  });

  it("does not confuse unavailable GLB data with missing assets", () => {
    assert.match(
      formatWorkforceReport(fixture(), "Show GLB characters"),
      /GLB character metadata: 0 available, 0 missing, 2 unknown/
    );
  });

  it("does not claim successful asset rendering", () => {
    assert.match(
      formatWorkforceReport(fixture()),
      /does not establish that an image or GLB renders successfully/
    );
  });

  it("preserves the town environment restriction", () => {
    assert.match(
      formatWorkforceReport(fixture(), "Show Troo Town buildings"),
      /restricted in this environment/
    );
  });

  it("does not fabricate town coverage", () => {
    assert.doesNotMatch(
      formatWorkforceReport(fixture(), "Show Troo Town buildings"),
      /Troo Town recorded assignments: 0/
    );
  });

  it("discloses incomplete service intelligence", () => {
    assert.match(
      formatWorkforceReport(fixture(), "Show building services"),
      /service catalog has not yet been connected/
    );
  });

  it("does not authorize operational changes", () => {
    assert.match(
      formatWorkforceReport(fixture()),
      /does not authorize operational changes/
    );
  });

  it("does not expose internal agent or binding identifiers", () => {
    assert.doesNotMatch(
      formatWorkforceReport(fixture()),
      /agent-a|agent-b|binding-a/
    );
  });

  it("bounds displayed agent names", () => {
    const data = fixture();

    data.workforce.agents[0].name = "A".repeat(500);

    assert.doesNotMatch(
      formatWorkforceReport(data),
      /A{121}/
    );
  });

  it("removes unsafe markup from displayed names", () => {
    const data = fixture();

    data.workforce.agents[0].name = "<script>Example</script>";

    assert.doesNotMatch(
      formatWorkforceReport(data),
      /<script>/
    );
  });
});
