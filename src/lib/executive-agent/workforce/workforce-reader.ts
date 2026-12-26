import "server-only";

import { asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import {
  aiAgents,
  aiAgentBuildingBindings,
} from "@/lib/db/schema";

import { buildWorkforceRegistry } from "./workforce-registry";
import { readWorkforceAssetMetadata } from "./workforce-asset-reader";

const MAX_WORKFORCE_AGENTS = 500;
const MAX_WORKFORCE_BINDINGS = 2000;

/**
 * Internal executive workforce reader.
 *
 * The caller must supply an authenticated and authorized
 * executive account ID, never an ID taken from user input.
 *
 * No schema initialization, database writes, credentials,
 * external requests, or agent execution.
 */
export async function readExecutiveWorkforceRegistry(
  ownerUserId: number
) {
  if (
    !Number.isSafeInteger(ownerUserId) ||
    ownerUserId <= 0
  ) {
    throw new Error("Invalid workforce owner scope");
  }

  const db = await getDb();

  const agents = await db
    .select({
      id: aiAgents.id,
      userId: aiAgents.userId,
      name: aiAgents.name,
      description: aiAgents.description,
      status: aiAgents.status,
      agentRuntimeType: aiAgents.agentRuntimeType,
    })
    .from(aiAgents)
    .where(eq(aiAgents.userId, ownerUserId))
    .orderBy(asc(aiAgents.id))
    .limit(MAX_WORKFORCE_AGENTS + 1);

  if (agents.length > MAX_WORKFORCE_AGENTS) {
    throw new Error("Workforce registry exceeds retrieval limit");
  }

  let bindings:
    | {
        id: string;
        userId: number;
        agentId: string | null;
        worldId: string;
        buildingId: string;
      }[]
    | null = null;

  try {
    bindings = await db
      .select({
        id: aiAgentBuildingBindings.id,
        userId: aiAgentBuildingBindings.userId,
        agentId: aiAgentBuildingBindings.agentId,
        worldId: aiAgentBuildingBindings.worldId,
        buildingId: aiAgentBuildingBindings.buildingId,
      })
      .from(aiAgentBuildingBindings)
      .where(
        eq(
          aiAgentBuildingBindings.userId,
          ownerUserId
        )
      )
      .orderBy(asc(aiAgentBuildingBindings.id))
      .limit(MAX_WORKFORCE_BINDINGS + 1);

    if (bindings.length > MAX_WORKFORCE_BINDINGS) {
      bindings = null;
    }
  } catch {
    // An unavailable source must not be reported as
    // an empty assignment registry.
    bindings = null;
  }

  const registry = buildWorkforceRegistry({
    ownerUserId,
    agents,
    bindings,
  });

  // Optional visual metadata cannot make the authenticated agent directory
  // disappear. Keep an explicit unavailable state, never infer missing assets.
  let visualAssets: Awaited<ReturnType<typeof readWorkforceAssetMetadata>> = [];
  let assetSourceStatus: "available" | "unavailable" = "available";
  try {
    visualAssets = await readWorkforceAssetMetadata(
      ownerUserId,
      registry.agents.map((agent) => agent.id)
    );
  } catch {
    assetSourceStatus = "unavailable";
    console.warn("[skipper-workforce] optional asset metadata lookup failed");
  }

  return {
    ...registry,
    visualAssets,
    assetSourceStatus,
  };
}
