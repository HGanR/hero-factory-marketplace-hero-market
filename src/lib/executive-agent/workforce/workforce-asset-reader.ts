import "server-only";

import { and, asc, eq, inArray, sql } from "drizzle-orm";
import {
  mysqlTable,
  varchar,
  int,
  json,
} from "drizzle-orm/mysql-core";

import { getDb } from "@/lib/db";
import { aiAgents } from "@/lib/db/schema";

import {
  resolveWorkforceAssets,
  type WorkforceProfileAssetSource,
  type WorkforceCharacterAssetSource,
} from "./workforce-assets";

const MAX_ASSET_AGENTS = 500;
const MAX_ANIMATION_METADATA_BYTES = 16384;

/**
 * Read mapping for the existing character table.
 *
 * This declaration does not create, migrate,
 * initialize, or modify the database.
 *
 * Protected storage fields are intentionally omitted.
 */
const workforceCharacters = mysqlTable(
  "ai_agent_characters",
  {
    agentId: varchar("agentId", { length: 36 }).primaryKey(),
    userId: int("userId").notNull(),
    assetId: varchar("assetId", { length: 36 }).notNull(),
    byteLength: int("byteLength", {
      unsigned: true,
    }).notNull(),
    animationNames: json("animationNames").notNull(),
    revision: int("revision", {
      unsigned: true,
    }).notNull(),
  }
);

export async function readWorkforceAssetMetadata(
  ownerUserId: number,
  authorizedAgentIds: readonly string[]
) {
  if (
    !Number.isSafeInteger(ownerUserId) ||
    ownerUserId <= 0
  ) {
    throw new Error("Invalid workforce asset owner scope");
  }

  if (authorizedAgentIds.length > MAX_ASSET_AGENTS) {
    throw new Error("Asset identity scope exceeds retrieval limit");
  }

  if (authorizedAgentIds.some(
    id => typeof id !== "string" ||
      id.trim().length === 0 ||
      id.length > 36
  )) {
    throw new Error("Invalid asset identity scope");
  }

  const agentIds = [...new Set(authorizedAgentIds)];

  if (agentIds.length === 0) {
    return [];
  }

  const db = await getDb();

  let profiles: WorkforceProfileAssetSource[] | null = null;
  let characters: WorkforceCharacterAssetSource[] | null = null;

  try {
    const rows = await db
      .select({
        agentId: aiAgents.id,
        userId: aiAgents.userId,
        hasProfileImage: sql<number>`
          CASE
            WHEN ${aiAgents.avatarImageUrl} IS NOT NULL
              AND CHAR_LENGTH(TRIM(${aiAgents.avatarImageUrl})) > 0
            THEN 1
            ELSE 0
          END
        `,
      })
      .from(aiAgents)
      .where(and(
        eq(aiAgents.userId, ownerUserId),
        inArray(aiAgents.id, agentIds)
      ))
      .orderBy(asc(aiAgents.id))
      .limit(agentIds.length + 1);

    if (rows.length > agentIds.length) {
      throw new Error("Profile metadata exceeds retrieval limit");
    }

    profiles = rows.map((row) => ({
      agentId: row.agentId,
      userId: row.userId,
      hasProfileImage: Number(row.hasProfileImage) === 1,
    }));
  } catch {
    profiles = null;
  }

  try {
    characters = await db
      .select({
        agentId: workforceCharacters.agentId,
        userId: workforceCharacters.userId,
        assetId: workforceCharacters.assetId,
        byteLength: workforceCharacters.byteLength,
        animationNames: sql<unknown>`CASE WHEN OCTET_LENGTH(${workforceCharacters.animationNames}) <= ${MAX_ANIMATION_METADATA_BYTES} THEN ${workforceCharacters.animationNames} ELSE NULL END`,
        revision: workforceCharacters.revision,
      })
      .from(workforceCharacters)
      .where(and(
        eq(workforceCharacters.userId, ownerUserId),
        inArray(workforceCharacters.agentId, agentIds)
      ))
      .orderBy(asc(workforceCharacters.agentId))
      .limit(agentIds.length + 1);

    if (
      characters.length > agentIds.length ||
      characters.some(row => row.animationNames === null)
    ) {
      characters = null;
    }
  } catch {
    characters = null;
  }

  return agentIds.map((agentId) =>
    resolveWorkforceAssets({
      ownerUserId,
      agentId,
      profiles,
      characters,
    })
  );
}
