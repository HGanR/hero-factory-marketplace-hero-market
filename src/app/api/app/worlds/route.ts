import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { requireUserId } from "@/lib/auth";
import { trooWorlds, trooWorldOwners } from "@/lib/db/schema";

export const dynamic = "force-dynamic";
function failure(error: unknown) {
  if (error instanceof Error && error.message === "Unauthorized")
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  console.error("member worlds", error);
  return NextResponse.json({ error: "World operation failed" }, { status: 500 });
}
export async function GET(req: NextRequest) {
  try {
    const userId = requireUserId(req);
    const db = await getDb();
    const worlds = await db.select({ id: trooWorlds.id, name: trooWorlds.name, isPublished: trooWorlds.isPublished })
      .from(trooWorldOwners).innerJoin(trooWorlds, eq(trooWorldOwners.worldId, trooWorlds.id))
      .where(eq(trooWorldOwners.userId, userId));
    return NextResponse.json({ worlds }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return failure(error); }
}
export async function POST(req: NextRequest) {
  try {
    const userId = requireUserId(req);
    const body = await req.json().catch(() => null);
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 180) return NextResponse.json({ error: "Enter a world name of up to 180 characters" }, { status: 400 });
    // UUID fits both legacy venue/world-link records and the world registry.
    const id = randomUUID();
    const db = await getDb();
    await db.transaction(async tx => {
      await tx.insert(trooWorlds).values({ id, name, slug: id, isDefault: false, isPublished: false });
      await tx.insert(trooWorldOwners).values({ worldId: id, userId });
    });
    return NextResponse.json({ world: { id, name, isPublished: false } }, { status: 201 });
  } catch (error) { return failure(error); }
}
// Publication is intentionally not exposed until the member renderer and asset validation are connected.
