import "server-only";

import { eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";

import {
  greenTerrainLayouts,
} from "@/lib/db/schema.green-terrain";

import {
  GREEN_WORLD_ID,
} from "@/lib/troo-world/green-terrain-layout";

import {
  greenLayoutBucket,
} from "@/lib/troo-world/green-terrain-store";

import {
  resolveWorkforceTownLayout,
} from "./workforce-town-layout";

const MAX_LAYOUT_BYTES = 12_000_000;

export async function readExecutiveTownSnapshot() {
  const bucket = greenLayoutBucket();
  const preview = bucket !== GREEN_WORLD_ID;

  try {
    const db = await getDb();

    async function readBucket(worldId: string) {
      const [row] = await db.select({
        revision: greenTerrainLayouts.revision,
        layout: sql<unknown>`
          CASE
            WHEN OCTET_LENGTH(
              ${greenTerrainLayouts.layout}
            ) <= ${MAX_LAYOUT_BYTES}
            THEN ${greenTerrainLayouts.layout}
            ELSE NULL
          END
        `,
        updatedAt: greenTerrainLayouts.updatedAt,
      })
        .from(greenTerrainLayouts)
        .where(eq(
          greenTerrainLayouts.worldId,
          worldId
        ))
        .limit(1);

      return row ?? null;
    }

    let row = await readBucket(bucket);

    let snapshotOrigin:
      | "production"
      | "preview"
      | "production-fallback" =
      preview ? "preview" : "production";

    if (!row && preview) {
      row = await readBucket(GREEN_WORLD_ID);
      snapshotOrigin = "production-fallback";
    }

    if (!row) {
      return {
        ...resolveWorkforceTownLayout(null),
        snapshotOrigin: null,
        updatedAt: null,
        readOnly: true as const,
      };
    }

    if (row.layout === null) {
      throw new Error("Town snapshot exceeds reader limit");
    }

    const layout =
      typeof row.layout === "string"
        ? JSON.parse(row.layout)
        : row.layout;

    return {
      ...resolveWorkforceTownLayout({
        revision: row.revision,
        layout,
      }),
      snapshotOrigin,
      updatedAt: row.updatedAt,
      readOnly: true as const,
    };

  } catch {
    return {
      ...resolveWorkforceTownLayout(null),
      sourceStatus: "unavailable" as const,
      snapshotOrigin: null,
      updatedAt: null,
      readOnly: true as const,
    };
  }
}
