import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  resolveWorkforceBuildings,
} from "./workforce-buildings";

const building = {
  userId: 1,
  worldId: "world-1",
  buildingId: "building-1",
  name: "Synthetic Office",
  description: "Synthetic operational building",
};

const assignment = {
  userId: 1,
  worldId: "world-1",
  buildingId: "building-1",
  agentId: "agent-1",
};

const service = {
  userId: 1,
  worldId: "world-1",
  buildingId: "building-1",
  serviceId: "service-1",
  title: "Synthetic Consultation",
  status: "active",
  agentId: "agent-1",
};

const base = {
  ownerUserId: 1,
  authorizedAgentIds: ["agent-1", "agent-2"],
  buildings: [building],
  assignments: [assignment],
  services: [service],
};

describe("SKIPPER building and service intelligence", () => {
  it("preserves persistent building identities", () => {
    const result = resolveWorkforceBuildings(base);

    assert.equal(
      result.buildings[0].buildingId,
      "building-1"
    );

    assert.equal(
      result.buildings[0].worldId,
      "world-1"
    );
  });

  it("recognizes assigned buildings", () => {
    const result = resolveWorkforceBuildings(base);
    assert.equal(result.buildings[0].coverage, "assigned");
    assert.equal(result.summary.assignedBuildings, 1);
  });

  it("recognizes buildings without agents", () => {
    const result = resolveWorkforceBuildings({
      ...base,
      assignments: [],
    });

    assert.equal(
      result.buildings[0].coverage,
      "unassigned"
    );

    assert.equal(result.summary.unassignedBuildings, 1);
  });

  it("supports multiple agents in one building", () => {
    const result = resolveWorkforceBuildings({
      ...base,
      assignments: [
        assignment,
        { ...assignment, agentId: "agent-2" },
      ],
    });

    assert.deepEqual(
      result.buildings[0].assignedAgentIds,
      ["agent-1", "agent-2"]
    );
  });

  it("supports one agent across multiple buildings", () => {
    const result = resolveWorkforceBuildings({
      ...base,
      buildings: [
        building,
        { ...building, buildingId: "building-2" },
      ],
      assignments: [
        assignment,
        { ...assignment, buildingId: "building-2" },
      ],
    });

    assert.equal(result.summary.assignedBuildings, 2);
  });

  it("does not merge identical building IDs across worlds", () => {
    const result = resolveWorkforceBuildings({
      ...base,
      buildings: [
        building,
        { ...building, worldId: "world-2" },
      ],
    });

    assert.equal(result.buildings.length, 2);
    assert.equal(result.summary.assignedBuildings, 1);
  });

  it("excludes buildings owned by other accounts", () => {
    const result = resolveWorkforceBuildings({
      ...base,
      buildings: [{ ...building, userId: 2 }],
    });

    assert.equal(result.summary.totalBuildings, 0);
  });

  it("excludes foreign assignments", () => {
    const result = resolveWorkforceBuildings({
      ...base,
      assignments: [{ ...assignment, userId: 2 }],
    });

    assert.equal(
      result.buildings[0].coverage,
      "unassigned"
    );
  });

  it("does not expose unauthorized agent identities", () => {
    const result = resolveWorkforceBuildings({
      ...base,
      assignments: [{
        ...assignment,
        agentId: "private-agent",
      }],
      services: [],
    });

    assert.equal(
      result.buildings[0].coverage,
      "unresolved"
    );

    assert.equal(
      result.buildings[0].unresolvedAssignments,
      1
    );

    assert.equal(
      JSON.stringify(result).includes("private-agent"),
      false
    );
  });

  it("associates services with their buildings", () => {
    const result = resolveWorkforceBuildings(base);

    assert.equal(
      result.buildings[0].services?.[0].serviceId,
      "service-1"
    );
  });

  it("recognizes services without assigned agents", () => {
    const result = resolveWorkforceBuildings({
      ...base,
      services: [{ ...service, agentId: null }],
    });

    assert.equal(
      result.buildings[0].services?.[0].assignmentStatus,
      "unassigned"
    );
  });

  it("excludes foreign service records", () => {
    const result = resolveWorkforceBuildings({
      ...base,
      services: [{ ...service, userId: 2 }],
    });

    assert.deepEqual(result.buildings[0].services, []);
  });

  it("distinguishes unavailable sources from empty sources", () => {
    const result = resolveWorkforceBuildings({
      ...base,
      buildings: null,
      assignments: null,
      services: null,
    });

    assert.equal(result.summary.totalBuildings, null);
    assert.equal(result.summary.assignedBuildings, null);
    assert.equal(result.sources.services, "unavailable");
  });

  it("does not invent coverage when assignments are unavailable", () => {
    const result = resolveWorkforceBuildings({
      ...base,
      assignments: null,
    });

    assert.equal(result.buildings[0].coverage, "unknown");
    assert.equal(result.summary.unassignedBuildings, null);
  });

  it("identifies unresolved building assignments", () => {
    const result = resolveWorkforceBuildings({
      ...base,
      assignments: [{
        ...assignment,
        buildingId: "missing-building",
      }],
    });

    assert.equal(
      result.summary.unresolvedBuildingAssignments,
      1
    );
  });

  it("identifies unresolved building services", () => {
    const result = resolveWorkforceBuildings({
      ...base,
      services: [{
        ...service,
        buildingId: "missing-building",
      }],
    });

    assert.equal(
      result.summary.unresolvedBuildingServices,
      1
    );
  });

  it("rejects duplicate building identities", () => {
    assert.throws(() =>
      resolveWorkforceBuildings({
        ...base,
        buildings: [building, building],
      })
    );
  });

  it("rejects duplicate service identities", () => {
    assert.throws(() =>
      resolveWorkforceBuildings({
        ...base,
        services: [service, service],
      })
    );
  });

  it("rejects invalid owner scope", () => {
    assert.throws(() =>
      resolveWorkforceBuildings({
        ...base,
        ownerUserId: 0,
      })
    );
  });

  it("excludes private storage and credential fields", () => {
    const buildingWithPrivateFields = {
        ...building,
        apiKey: "synthetic-private-key",
        blobPath: "synthetic-private-path",
      };
    const result = resolveWorkforceBuildings({
      ...base,
      buildings: [buildingWithPrivateFields],
    });

    assert.equal(
      JSON.stringify(result).includes("synthetic-private"),
      false
    );
  });
});
