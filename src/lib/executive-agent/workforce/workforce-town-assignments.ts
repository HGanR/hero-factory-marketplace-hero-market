import type {
  TownPlacement,
} from "./workforce-town-layout";

export type TownNpcSource = {
  npcId: string;
  worldId: string | null;
  name: string;
  role: string;
  title: string | null;
  isActive: boolean;
};

export type TownAssignmentSource = {
  worldId: string;
  buildingId: string;
  agentId: string;
  source: string;
  status: string;
};

export function resolveTownAssignments(input: {
  worldId: string;
  placements: readonly TownPlacement[] | null;
  authorizedNpcs: readonly TownNpcSource[] | null;
  assignments: readonly TownAssignmentSource[] | null;
}) {
  if (!input.worldId.trim()) {
    throw new Error("Invalid town world identity");
  }

  const npcs = new Map<string, TownNpcSource>();

  for (const npc of input.authorizedNpcs ?? []) {
    if (npc.worldId !== input.worldId) continue;

    if (!npc.npcId.trim() || npcs.has(npc.npcId)) {
      throw new Error("Ambiguous NPC identity");
    }

    npcs.set(npc.npcId, npc);
  }

  const placements = new Map<string, TownPlacement>();

  for (const placement of input.placements ?? []) {
    if (placement.worldId !== input.worldId) continue;

    if (placements.has(placement.buildingId)) {
      throw new Error("Ambiguous placement identity");
    }

    placements.set(placement.buildingId, placement);
  }

  const seen = new Set<string>();

  const assignments = (input.assignments ?? [])
    .filter(row => row.worldId === input.worldId)
    .map(row => {
      if (!row.buildingId.trim()) {
        throw new Error("Invalid assignment identity");
      }

      if (seen.has(row.buildingId)) {
        throw new Error("Ambiguous building assignment");
      }

      seen.add(row.buildingId);

      const npc = row.source === "npc"
        ? npcs.get(row.agentId)
        : undefined;

      const placement = placements.get(row.buildingId);

      const placementStatus =
        input.placements === null
          ? "unknown"
          : !placement
            ? "missing"
            : !placement.visible
              ? "hidden"
              : placement.classification === "unclassified"
                ? "unclassified"
                : "visible-building";

      const agentStatus =
        row.source !== "npc"
          ? "unsupported-source"
          : input.authorizedNpcs === null
            ? "unknown"
            : !npc
              ? "unresolved"
              : npc.isActive
                ? "active"
                : "inactive";

      const publicationStatus =
        row.status === "published"
          ? "published"
          : row.status === "unlisted"
            ? "unlisted"
            : "unknown";

      return {
        worldId: row.worldId,
        buildingId: row.buildingId,
        buildingName: placement?.name ?? null,
        placementStatus,
        publicationStatus,
        agentStatus,
        npc: npc ? {
          npcId: npc.npcId,
          name: npc.name,
          role: npc.role,
          title: npc.title,
        } : null,
        eligiblePublishedAssignment:
          placementStatus === "visible-building" &&
          agentStatus === "active" &&
          publicationStatus === "published",
      };
    });

  const buildings = [...placements.values()]
    .filter(row =>
      row.visible &&
      row.classification !== "unclassified"
    )
    .map(row => ({
      buildingId: row.buildingId,
      name: row.name,
      assignmentStatus:
        input.assignments === null
          ? "unknown"
          : seen.has(row.buildingId)
            ? "recorded"
            : "no-record",
    }));

  return {
    worldId: input.worldId,
    readOnly: true as const,
    sources: {
      placements: input.placements === null
        ? "unavailable" : "available",
      npcs: input.authorizedNpcs === null
        ? "unavailable" : "available",
      assignments: input.assignments === null
        ? "unavailable" : "available",
    },
    assignments,
    buildings,
    summary: {
      recordedAssignments:
        input.assignments === null
          ? null : assignments.length,
      eligiblePublishedAssignments:
        input.assignments === null ||
        input.authorizedNpcs === null ||
        input.placements === null
          ? null
          : assignments.filter(
              row => row.eligiblePublishedAssignment
            ).length,
      buildingsWithoutAssignmentRecord:
        input.assignments === null ||
        input.placements === null
          ? null
          : buildings.filter(
              row => row.assignmentStatus === "no-record"
            ).length,
    },
  };
}
