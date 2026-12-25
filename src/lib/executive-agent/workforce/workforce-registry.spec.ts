import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildWorkforceRegistry,
  type WorkforceAgentSource,
  type WorkforceBindingSource,
} from "./workforce-registry";

const agent: WorkforceAgentSource = {
  id: "agent-1",
  userId: 1,
  name: "Test Agent",
  description: "Synthetic test fixture",
  status: "draft",
  agentRuntimeType: "general",
};

const binding: WorkforceBindingSource = {
  id: "binding-1",
  userId: 1,
  agentId: "agent-1",
  worldId: "world-1",
  buildingId: "building-1",
};

describe("SKIPPER workforce registry", () => {
  it("preserves persistent agent identities", () => {
    const result = buildWorkforceRegistry({
      ownerUserId: 1,
      agents: [agent],
      bindings: [],
    });

    assert.equal(result.agents[0].id, agent.id);
    assert.equal(result.readOnly, true);
    assert.equal(result.accessScope, "owner-only");
  });

  it("excludes agents belonging to another account", () => {
    const result = buildWorkforceRegistry({
      ownerUserId: 1,
      agents: [
        agent,
        { ...agent, id: "foreign-agent", userId: 2 },
      ],
      bindings: [],
    });

    assert.equal(result.agents.length, 1);
  });

  it("supports multiple building assignments", () => {
    const result = buildWorkforceRegistry({
      ownerUserId: 1,
      agents: [agent],
      bindings: [
        binding,
        {
          ...binding,
          id: "binding-2",
          buildingId: "building-2",
        },
      ],
    });

    assert.equal(result.agents.length, 1);
    assert.equal(result.agents[0].assignments.length, 2);
    assert.equal(result.summary.assignedAgents, 1);
  });

  it("excludes foreign building bindings", () => {
    const result = buildWorkforceRegistry({
      ownerUserId: 1,
      agents: [agent],
      bindings: [{ ...binding, userId: 2 }],
    });

    assert.equal(result.agents[0].assignments.length, 0);
    assert.equal(result.summary.unassignedAgents, 1);
  });

  it("identifies unresolved owned bindings", () => {
    const result = buildWorkforceRegistry({
      ownerUserId: 1,
      agents: [agent],
      bindings: [
        { ...binding, agentId: "missing-agent" },
      ],
    });

    assert.deepEqual(
      result.unresolvedBindingIds,
      ["binding-1"]
    );
  });

  it("distinguishes unavailable data from empty data", () => {
    const result = buildWorkforceRegistry({
      ownerUserId: 1,
      agents: [agent],
      bindings: null,
    });

    assert.equal(result.bindingSourceStatus, "unavailable");
    assert.equal(result.agents[0].assignmentStatus, "unknown");
    assert.equal(result.summary.assignedAgents, null);
    assert.equal(result.summary.unassignedAgents, null);
  });

  it("does not serialize credentials or private fields", () => {
    const source = {
      ...agent,
      llmApiKeyEnc: "synthetic-secret",
      systemPrompt: "private-instructions",
    };

    const sourceBinding = {
      ...binding,
      apiKey: "synthetic-building-secret",
    };

    const result = buildWorkforceRegistry({
      ownerUserId: 1,
      agents: [source],
      bindings: [sourceBinding],
    });

    const serialized = JSON.stringify(result);

    assert.equal(serialized.includes("synthetic-secret"), false);
    assert.equal(serialized.includes("private-instructions"), false);
    assert.equal(serialized.includes("synthetic-building-secret"), false);
    assert.equal(serialized.includes("apiKey"), false);
  });

  it("rejects invalid owner scope", () => {
    assert.throws(() =>
      buildWorkforceRegistry({
        ownerUserId: 0,
        agents: [agent],
        bindings: [binding],
      })
    );
  });

  it("rejects duplicate agent identities", () => {
    assert.throws(() =>
      buildWorkforceRegistry({
        ownerUserId: 1,
        agents: [agent, agent],
        bindings: [],
      })
    );
  });

  it("rejects duplicate binding identities", () => {
    assert.throws(() =>
      buildWorkforceRegistry({
        ownerUserId: 1,
        agents: [agent],
        bindings: [binding, binding],
      })
    );
  });
});
