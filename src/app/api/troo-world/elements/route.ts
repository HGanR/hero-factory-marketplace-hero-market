/**
 * GET /api/troo-world/elements
 * Returns world elements for the default/active Troo World.
 */
import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { trooWorldElements, trooWorlds } from "@/lib/db/schema";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const DEFAULT_WORLD_ID = "default";

export async function GET(request: NextRequest) {
  try {
    const db = await getDb();
    const worldId = request.nextUrl.searchParams.get("worldId") ?? DEFAULT_WORLD_ID;

    if (worldId !== DEFAULT_WORLD_ID && worldId !== "green-terrain") {
      const [world] = await db.select({ isPublished: trooWorlds.isPublished })
        .from(trooWorlds).where(eq(trooWorlds.id, worldId)).limit(1);
      if (!world?.isPublished) {
        return NextResponse.json({ error: "World not found" }, { status: 404 });
      }
    }

    const elements = await db
      .select()
      .from(trooWorldElements)
      .where(eq(trooWorldElements.worldId, worldId));

    return NextResponse.json(
      {
        elements: elements.map((e) => ({
          id: e.id,
          type: e.type,
          posX: Number(e.posX),
          posY: Number(e.posY),
          posZ: Number(e.posZ),
          rotY: Number(e.rotY),
          scale: Number(e.scale),
          colorHex: e.colorHex,
          color2Hex: e.color2Hex,
          label: e.label,
          isDefault: e.isDefault,
        })),
      },
      {
        headers: {
          "Cache-Control": "private, no-store, no-cache, must-revalidate, max-age=0",
          Pragma: "no-cache",
        },
      },
    );
  } catch (e: unknown) {
    const err = e as { errno?: number; message?: string };
    if (err?.errno === 1146 || err?.message?.includes("doesn't exist")) {
      return NextResponse.json({ elements: [] });
    }
    console.error("[troo-world elements]", e);
    return NextResponse.json({ error: "Failed to load elements" }, { status: 500 });
  }
}
