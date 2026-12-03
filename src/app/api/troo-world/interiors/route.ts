import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { trooWorlds, trooWorldPlacements } from "@/lib/db/schema";
import { venueInteriorNodes } from "@/lib/db/schema.worlds";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const worldId = request.nextUrl.searchParams.get("worldId");
  if (!worldId || worldId.length > 36) {
    return NextResponse.json({ error: "World not found" }, { status: 404 });
  }
  try {
    const db = await getDb();
    const [world] = await db.select({ id: trooWorlds.id })
      .from(trooWorlds)
      .where(and(eq(trooWorlds.id, worldId), eq(trooWorlds.isPublished, true))).limit(1);
    if (!world) return NextResponse.json({ error: "World not found" }, { status: 404 });
    const placements = await db.select({ id: trooWorldPlacements.id })
      .from(trooWorldPlacements).where(eq(trooWorldPlacements.worldId, worldId));
    const valid = new Set(placements.map(p => String(p.id)));
    const nodes = await db.select({
      id: venueInteriorNodes.id,
      placementId: venueInteriorNodes.placementId,
      title: venueInteriorNodes.title,
      nodeType: venueInteriorNodes.nodeType,
      posX: venueInteriorNodes.posX,
      posY: venueInteriorNodes.posY,
      posZ: venueInteriorNodes.posZ,
      rotY: venueInteriorNodes.rotY,
    }).from(venueInteriorNodes).where(and(
      eq(venueInteriorNodes.worldId, worldId),
      eq(venueInteriorNodes.isActive, true),
      eq(venueInteriorNodes.accessType, "public"),
    ));
    return NextResponse.json({ worldId, interiors: nodes.filter(n => valid.has(n.placementId)) },
      { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[troo-world interiors]", error);
    return NextResponse.json({ error: "Failed to load interiors" }, { status: 500 });
  }
}
