import "server-only";

import { and, eq, asc } from "drizzle-orm";
import { mysqlTable, varchar } from "drizzle-orm/mysql-core";

import { getDb } from "@/lib/db";
import {
  oasisNpcs,
  trooWorldPlacements,
} from "@/lib/db/schema";

import {
  GREEN_WORLD_ID,
} from "@/lib/troo-world/green-terrain-layout";

import {
  readExecutiveTownSnapshot,
} from "./workforce-town-reader";

import {
  resolveTownAssignments,
  type TownNpcSource,
  type TownAssignmentSource,
} from "./workforce-town-assignments";

const MAX_NPCS = 500;
const MAX_ASSIGNMENTS = 2000;
const MAX_PLACEMENTS = 5000;

// Read-only mapping of the existing assignment table.
// This declaration does not create or migrate the table.
const townAssignments = mysqlTable(
  "green_terrain_agent_assignments",
  {
    worldId: varchar("world_id", { length: 128 }).notNull(),
    buildingId: varchar("building_id", { length: 128 }).notNull(),
    agentId: varchar("agent_id", { length: 128 }).notNull(),
    source: varchar("source", { length: 32 }).notNull(),
    status: varchar("status", { length: 32 }).notNull(),
  }
);

export async function readExecutiveTownAssignments(
  ownerUserId: number
) {
  if (
    !Number.isSafeInteger(ownerUserId) ||
    ownerUserId <= 0
  ) {
    throw new Error("Invalid town assignment owner scope");
  }

  const db = await getDb();
  const snapshot = await readExecutiveTownSnapshot();

  let authorizedNpcs: TownNpcSource[] | null = null;
  let assignments: TownAssignmentSource[] | null = null;
  let registeredPlacementIds: Set<string> | null = null;

  try {
    const rows = await db.select({
      npcId: oasisNpcs.npcId,
      worldId: oasisNpcs.worldId,
      name: oasisNpcs.name,
      role: oasisNpcs.role,
      title: oasisNpcs.title,
      isActive: oasisNpcs.isActive,
    })
      .from(oasisNpcs)
      .where(and(
        eq(oasisNpcs.worldId, GREEN_WORLD_ID),
        eq(oasisNpcs.ownerId, ownerUserId)
      ))
      .orderBy(asc(oasisNpcs.npcId))
      .limit(MAX_NPCS + 1);

    if (rows.length <= MAX_NPCS) {
      authorizedNpcs = rows;
    }
  } catch {
    authorizedNpcs = null;
  }

  try {
    const rows = await db.select({
      worldId: townAssignments.worldId,
      buildingId: townAssignments.buildingId,
      agentId: townAssignments.agentId,
      source: townAssignments.source,
      status: townAssignments.status,
    })
      .from(townAssignments)
      .where(eq(
        townAssignments.worldId,
        GREEN_WORLD_ID
      ))
      .orderBy(asc(townAssignments.buildingId))
      .limit(MAX_ASSIGNMENTS + 1);

    if (rows.length <= MAX_ASSIGNMENTS) {
      assignments = rows;
    }
  } catch {
    assignments = null;
  }

  try {
    const rows = await db.select({
      elementKey: trooWorldPlacements.elementKey,
    })
      .from(trooWorldPlacements)
      .where(eq(
        trooWorldPlacements.worldId,
        GREEN_WORLD_ID
      ))
      .orderBy(asc(trooWorldPlacements.elementKey))
      .limit(MAX_PLACEMENTS + 1);

    if (rows.length <= MAX_PLACEMENTS) {
      registeredPlacementIds = new Set(
        rows.map(row => row.elementKey)
      );
    }
  } catch {
    registeredPlacementIds = null;
  }

  const registry = resolveTownAssignments({
    worldId: GREEN_WORLD_ID,
    placements:
      snapshot.sourceStatus === "available"
        ? snapshot.placements
        : null,
    authorizedNpcs,
    assignments,
  });

  const resolvedAssignments = registry.assignments.map(
    row => {
      const placementRegistration =
        registeredPlacementIds === null
          ? "unknown"
          : registeredPlacementIds.has(row.buildingId)
            ? "registered"
            : "missing";

      const propertyChatEligibility =
        placementRegistration === "unknown" ||
        row.agentStatus === "unknown" ||
        row.agentStatus === "unresolved" ||
        row.placementStatus === "unknown" ||
        snapshot.snapshotOrigin === "preview"
          ? "unknown"
          : row.eligiblePublishedAssignment &&
            placementRegistration === "registered"
              ? "eligible"
              : "not-eligible";

      return {
        ...row,
        placementRegistration,
        propertyChatEligibility,
      };
    }
  );

  return {
    ...registry,
    accessScope: "owner-scoped-npcs" as const,
    snapshot,
    assignments: resolvedAssignments,
    placementRegistrationSource:
      registeredPlacementIds === null
        ? "unavailable"
        : "available",
    summary: {
      ...registry.summary,
      propertyChatEligibleAssignments:
        registeredPlacementIds === null ||
        authorizedNpcs === null ||
        assignments === null ||
        snapshot.sourceStatus !== "available" ||
        snapshot.snapshotOrigin === "preview" ||
        resolvedAssignments.some(
          row => row.propertyChatEligibility === "unknown"
        )
          ? null
          : resolvedAssignments.filter(
              row => row.propertyChatEligibility === "eligible"
            ).length,
    },
  };
}
