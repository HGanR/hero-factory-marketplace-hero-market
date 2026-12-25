import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type {
  TownPlacement,
} from "./workforce-town-layout";

import {
  resolveTownAssignments,
} from "./workforce-town-assignments";

const placement: TownPlacement = {
  worldId: "green-terrain",
  buildingId: "building-1",
  name: "Synthetic Building",
  kind: "permanent-building",
  classification: "confirmed-building",
  visible: true,
  serviceDestinations: [],
};

const npc = {
  npcId: "npc-1",
  worldId: "green-terrain",
  name: "Synthetic Agent",
  role: "secretary",
  title: "Receptionist",
  isActive: true,
};

const assignment = {
  worldId: "green-terrain",
  buildingId: "building-1",
  agentId: "npc-1",
  source: "npc",
  status: "published",
};

const base = {
  worldId: "green-terrain",
  placements: [placement],
  authorizedNpcs: [npc],
  assignments: [assignment],
};

describe("SKIPPER town assignment intelligence", () => {
  it("resolves a published assignment", () => {
    const r = resolveTownAssignments(base);
    assert.equal(
      r.summary.eligiblePublishedAssignments, 1
    );
    assert.equal(r.assignments[0].npc?.npcId, "npc-1");
  });

  it("preserves existing NPC duties", () => {
    const r = resolveTownAssignments(base);
    assert.equal(
      r.assignments[0].npc?.title, "Receptionist"
    );
  });

  it("recognizes unlisted assignments", () => {
    const r = resolveTownAssignments({
      ...base,
      assignments: [{
        ...assignment, status: "unlisted",
      }],
    });
    assert.equal(
      r.assignments[0].publicationStatus, "unlisted"
    );
    assert.equal(
      r.summary.eligiblePublishedAssignments, 0
    );
  });

  it("recognizes inactive NPCs", () => {
    const r = resolveTownAssignments({
      ...base,
      authorizedNpcs: [{ ...npc, isActive: false }],
    });
    assert.equal(r.assignments[0].agentStatus, "inactive");
    assert.equal(
      r.summary.eligiblePublishedAssignments, 0
    );
  });

  it("does not expose unresolved agent identities", () => {
    const r = resolveTownAssignments({
      ...base,
      assignments: [{
        ...assignment, agentId: "private-npc",
      }],
    });
    assert.equal(r.assignments[0].agentStatus, "unresolved");
    assert.equal(r.assignments[0].npc, null);
    assert.equal(
      JSON.stringify(r).includes("private-npc"), false
    );
  });

  it("excludes NPCs from other worlds", () => {
    const r = resolveTownAssignments({
      ...base,
      authorizedNpcs: [{ ...npc, worldId: "other-world" }],
    });
    assert.equal(r.assignments[0].npc, null);
  });

  it("excludes assignments from other worlds", () => {
    const r = resolveTownAssignments({
      ...base,
      assignments: [{
        ...assignment, worldId: "other-world",
      }],
    });
    assert.equal(r.summary.recordedAssignments, 0);
  });

  it("identifies missing building placements", () => {
    const r = resolveTownAssignments({
      ...base, placements: [],
    });
    assert.equal(r.assignments[0].placementStatus, "missing");
  });

  it("identifies hidden buildings", () => {
    const r = resolveTownAssignments({
      ...base,
      placements: [{ ...placement, visible: false }],
    });
    assert.equal(r.assignments[0].placementStatus, "hidden");
    assert.equal(
      r.summary.eligiblePublishedAssignments, 0
    );
  });

  it("does not classify arbitrary imports as buildings", () => {
    const r = resolveTownAssignments({
      ...base,
      placements: [{
        ...placement,
        kind: "imported-model",
        classification: "unclassified",
      }],
    });
    assert.equal(
      r.assignments[0].placementStatus, "unclassified"
    );
    assert.equal(
      r.summary.eligiblePublishedAssignments, 0
    );
  });

  it("identifies buildings without assignment records", () => {
    const r = resolveTownAssignments({
      ...base, assignments: [],
    });
    assert.equal(
      r.summary.buildingsWithoutAssignmentRecord, 1
    );
  });

  it("preserves unavailable assignment semantics", () => {
    const r = resolveTownAssignments({
      ...base, assignments: null,
    });
    assert.equal(r.summary.recordedAssignments, null);
    assert.equal(r.buildings[0].assignmentStatus, "unknown");
  });

  it("preserves unavailable NPC semantics", () => {
    const r = resolveTownAssignments({
      ...base, authorizedNpcs: null,
    });
    assert.equal(r.assignments[0].agentStatus, "unknown");
    assert.equal(
      r.summary.eligiblePublishedAssignments, null
    );
  });

  it("preserves unavailable placement semantics", () => {
    const r = resolveTownAssignments({
      ...base, placements: null,
    });
    assert.equal(r.assignments[0].placementStatus, "unknown");
    assert.equal(
      r.summary.eligiblePublishedAssignments, null
    );
  });

  it("rejects duplicate NPC identities", () => {
    assert.throws(() => resolveTownAssignments({
      ...base, authorizedNpcs: [npc, npc],
    }));
  });

  it("rejects duplicate building assignments", () => {
    assert.throws(() => resolveTownAssignments({
      ...base, assignments: [assignment, assignment],
    }));
  });

  it("rejects duplicate placement identities", () => {
    assert.throws(() => resolveTownAssignments({
      ...base, placements: [placement, placement],
    }));
  });

  it("does not resolve unsupported assignment sources", () => {
    const r = resolveTownAssignments({
      ...base,
      assignments: [{ ...assignment, source: "unknown" }],
    });
    assert.equal(
      r.assignments[0].agentStatus, "unsupported-source"
    );
    assert.equal(r.assignments[0].npc, null);
  });

  it("does not accept unknown publication states", () => {
    const r = resolveTownAssignments({
      ...base,
      assignments: [{ ...assignment, status: "unknown" }],
    });
    assert.equal(
      r.summary.eligiblePublishedAssignments, 0
    );
  });

  it("does not expose private NPC fields", () => {
    const npcWithPrivateFields = {
        ...npc,
        systemPrompt: "synthetic-private-prompt",
        apiKey: "synthetic-private-key",
      };
    const r = resolveTownAssignments({
      ...base,
      authorizedNpcs: [npcWithPrivateFields],
    });
    assert.equal(
      JSON.stringify(r).includes("synthetic-private"), false
    );
  });
});
