/**
 * Read-only operational building intelligence.
 *
 * Building identities are scoped by world and building ID.
 * Names are descriptive metadata, never identity keys.
 */

export type WorkforceBuildingSource = {
  userId: number;
  worldId: string;
  buildingId: string;
  name: string;
  description: string | null;
};

export type WorkforceBuildingAssignmentSource = {
  userId: number;
  worldId: string;
  buildingId: string;
  agentId: string | null;
};

export type WorkforceBuildingServiceSource = {
  userId: number;
  worldId: string;
  buildingId: string;
  serviceId: string;
  title: string;
  status: string;
  agentId: string | null;
};

export function resolveWorkforceBuildings(input: {
  ownerUserId: number;
  authorizedAgentIds: readonly string[];
  buildings: readonly WorkforceBuildingSource[] | null;
  assignments:
    readonly WorkforceBuildingAssignmentSource[] | null;
  services:
    readonly WorkforceBuildingServiceSource[] | null;
}) {
  if (
    !Number.isSafeInteger(input.ownerUserId) ||
    input.ownerUserId <= 0
  ) {
    throw new Error("Invalid workforce building scope");
  }

  const agentIds = new Set(input.authorizedAgentIds);

  const ownedBuildings = (input.buildings ?? []).filter(
    row => row.userId === input.ownerUserId
  );

  const ownedAssignments = (input.assignments ?? []).filter(
    row => row.userId === input.ownerUserId
  );

  const ownedServices = (input.services ?? []).filter(
    row => row.userId === input.ownerUserId
  );

  const buildingKey = (
    worldId: string,
    buildingId: string
  ) => JSON.stringify([worldId, buildingId]);

  const knownBuildings = new Set<string>();

  for (const building of ownedBuildings) {
    if (
      !building.worldId.trim() ||
      !building.buildingId.trim()
    ) {
      throw new Error("Invalid building identity");
    }

    const key = buildingKey(
      building.worldId,
      building.buildingId
    );

    if (knownBuildings.has(key)) {
      throw new Error("Duplicate building identity");
    }

    knownBuildings.add(key);
  }

  const serviceKeys = new Set<string>();

  for (const service of ownedServices) {
    if (!service.serviceId.trim()) {
      throw new Error("Invalid service identity");
    }

    const key = JSON.stringify([
      service.worldId,
      service.serviceId,
    ]);

    if (serviceKeys.has(key)) {
      throw new Error("Duplicate service identity");
    }

    serviceKeys.add(key);
  }

  const buildings = ownedBuildings.map(building => {
    const matchesBuilding = (row: {
      worldId: string;
      buildingId: string;
    }) =>
      row.worldId === building.worldId &&
      row.buildingId === building.buildingId;

    const assignments =
      ownedAssignments.filter(matchesBuilding);

    const assignedAgentIds = [...new Set(
      assignments
        .map(row => row.agentId)
        .filter(
          (id): id is string =>
            id !== null && agentIds.has(id)
        )
    )];

    const unresolvedAssignments = assignments.filter(
      row =>
        row.agentId !== null &&
        !agentIds.has(row.agentId)
    ).length;

    const coverage =
      input.assignments === null
        ? "unknown"
        : assignedAgentIds.length > 0
          ? "assigned"
          : unresolvedAssignments > 0
            ? "unresolved"
            : "unassigned";

    const services = ownedServices
      .filter(matchesBuilding)
      .map(service => ({
        serviceId: service.serviceId,
        title: service.title,
        status: service.status,
        assignedAgentId:
          service.agentId !== null &&
          agentIds.has(service.agentId)
            ? service.agentId
            : null,
        assignmentStatus:
          service.agentId === null
            ? "unassigned"
            : agentIds.has(service.agentId)
              ? "assigned"
              : "unresolved",
      }));

    return {
      worldId: building.worldId,
      buildingId: building.buildingId,
      name: building.name,
      description: building.description,
      coverage,
      assignedAgentIds,
      unresolvedAssignments:
        input.assignments === null
          ? null
          : unresolvedAssignments,
      services:
        input.services === null
          ? null
          : services,
    };
  });

  const unresolvedBuildingAssignments =
    input.buildings === null ||
    input.assignments === null
      ? null
      : ownedAssignments.filter(row =>
          !knownBuildings.has(
            buildingKey(row.worldId, row.buildingId)
          )
        ).length;

  const unresolvedBuildingServices =
    input.buildings === null ||
    input.services === null
      ? null
      : ownedServices.filter(row =>
          !knownBuildings.has(
            buildingKey(row.worldId, row.buildingId)
          )
        ).length;

  return {
    readOnly: true,
    sources: {
      buildings:
        input.buildings === null
          ? "unavailable"
          : "available",
      assignments:
        input.assignments === null
          ? "unavailable"
          : "available",
      services:
        input.services === null
          ? "unavailable"
          : "available",
    },
    buildings,
    summary: {
      totalBuildings:
        input.buildings === null
          ? null
          : buildings.length,
      assignedBuildings:
        input.buildings === null ||
        input.assignments === null
          ? null
          : buildings.filter(
              row => row.coverage === "assigned"
            ).length,
      unassignedBuildings:
        input.buildings === null ||
        input.assignments === null
          ? null
          : buildings.filter(
              row => row.coverage === "unassigned"
            ).length,
      unresolvedBuildingAssignments,
      unresolvedBuildingServices,
    },
  };
}
