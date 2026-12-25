/**
 * SKIPPER Unified Workforce Intelligence.
 *
 * Pure, read-only registry normalization.
 * No database writes, external requests, or execution authority.
 */

export const WORKFORCE_REGISTRY_VERSION = "1.0.0";

export type WorkforceAgentSource = {
  id: string;
  userId: number;
  name: string;
  description: string | null;
  status: string;
  agentRuntimeType: string | null;
};

export type WorkforceBindingSource = {
  id: string;
  userId: number;
  agentId: string | null;
  worldId: string;
  buildingId: string;
};

export type WorkforceAssignment = {
  id: string;
  worldId: string;
  buildingId: string;
};

export type WorkforceAgent = {
  id: string;
  name: string;
  description: string | null;
  status: string;
  runtimeType: string | null;
  assignments: WorkforceAssignment[];
  assignmentStatus: "assigned" | "unassigned" | "unknown";
};

export type WorkforceRegistryInput = {
  ownerUserId: number;
  agents: readonly WorkforceAgentSource[];
  bindings: readonly WorkforceBindingSource[] | null;
};

export function buildWorkforceRegistry(
  input: WorkforceRegistryInput
) {
  if (
    !Number.isSafeInteger(input.ownerUserId) ||
    input.ownerUserId <= 0
  ) {
    throw new Error("Invalid workforce owner scope");
  }

  const ownedAgents = new Map<string, WorkforceAgentSource>();

  for (const agent of input.agents) {
    if (agent.userId !== input.ownerUserId) continue;
    if (!agent.id.trim()) continue;

    if (ownedAgents.has(agent.id)) {
      throw new Error("Duplicate workforce agent identity");
    }

    ownedAgents.set(agent.id, agent);
  }

  const assignments = new Map<
    string,
    WorkforceAssignment[]
  >();

  const unresolvedBindingIds: string[] = [];
  const seenBindings = new Set<string>();

  for (const binding of input.bindings ?? []) {
    if (binding.userId !== input.ownerUserId) continue;

    if (seenBindings.has(binding.id)) {
      throw new Error("Duplicate workforce binding identity");
    }

    seenBindings.add(binding.id);

    if (
      !binding.agentId ||
      !ownedAgents.has(binding.agentId) ||
      !binding.worldId.trim() ||
      !binding.buildingId.trim()
    ) {
      unresolvedBindingIds.push(binding.id);
      continue;
    }

    const list = assignments.get(binding.agentId) ?? [];

    list.push({
      id: binding.id,
      worldId: binding.worldId,
      buildingId: binding.buildingId,
    });

    assignments.set(binding.agentId, list);
  }

  const agents: WorkforceAgent[] = Array.from(
    ownedAgents.values(),
    (agent) => {
      const linked = assignments.get(agent.id) ?? [];

      return {
        id: agent.id,
        name: agent.name,
        description: agent.description,
        status: agent.status,
        runtimeType: agent.agentRuntimeType,
        assignments: linked,
        assignmentStatus:
          input.bindings === null
            ? "unknown"
            : linked.length > 0
              ? "assigned"
              : "unassigned",
      };
    }
  );

  return {
    version: WORKFORCE_REGISTRY_VERSION,
    accessScope: "owner-only" as const,
    readOnly: true as const,
    bindingSourceStatus:
      input.bindings === null
        ? "unavailable" as const
        : "available" as const,
    agents,
    unresolvedBindingIds,
    summary: {
      totalAgents: agents.length,
      assignedAgents:
        input.bindings === null
          ? null
          : agents.filter(
              (a) => a.assignmentStatus === "assigned"
            ).length,
      unassignedAgents:
        input.bindings === null
          ? null
          : agents.filter(
              (a) => a.assignmentStatus === "unassigned"
            ).length,
      unresolvedBindings:
        input.bindings === null
          ? null
          : unresolvedBindingIds.length,
    },
  };
}
