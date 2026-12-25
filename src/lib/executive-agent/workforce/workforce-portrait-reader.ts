import "server-only";

import { and, eq, sql } from "drizzle-orm";

import { getDb } from "@/lib/db";
import { aiAgents } from "@/lib/db/schema";

import {
  isValidPortraitAgentId,
  MAX_PORTRAIT_DATA_URI_LENGTH,
} from "./workforce-portrait";

export async function readExecutiveAgentPortrait(
  ownerUserId: number,
  agentId: string
) {
  if (
    !Number.isSafeInteger(ownerUserId) ||
    ownerUserId <= 0 ||
    !isValidPortraitAgentId(agentId)
  ) {
    throw new Error("Invalid portrait scope");
  }

  const db = await getDb();

  const rows = await db.select({
    image: sql<string | null>`
      CASE
        WHEN OCTET_LENGTH(${aiAgents.avatarImageUrl})
          <= ${MAX_PORTRAIT_DATA_URI_LENGTH}
        THEN ${aiAgents.avatarImageUrl}
        ELSE NULL
      END
    `,
  })
    .from(aiAgents)
    .where(and(
      eq(aiAgents.userId, ownerUserId),
      eq(aiAgents.id, agentId)
    ))
    .limit(1);

  return rows[0]?.image ?? null;
}
