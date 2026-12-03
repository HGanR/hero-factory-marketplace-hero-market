import { readMemberBuildingCapability } from "@/lib/troo-world/member-building-capability";
import {storefrontForModel} from '@/lib/world-assets/storefront';
/**
 * GET /api/world-assets/me — Assets owned by current user/workspace
 */
import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { userWorldAssets, worldLibraryAssets } from "@/lib/db/schema.worlds";
import { getAuthedUserId } from "@/lib/api/auth";

export async function GET(request: NextRequest) {
  try {
    const userId = await getAuthedUserId();
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const db = await getDb();

    const owned = await db
      .select({
        id: userWorldAssets.id,
        assetId: userWorldAssets.assetId,
        licenseScope: userWorldAssets.licenseScope,
        remainingPlacements: userWorldAssets.remainingPlacements,
        purchasedAt: userWorldAssets.purchasedAt,
        slug: worldLibraryAssets.slug,
        name: worldLibraryAssets.name,
        category: worldLibraryAssets.category,
        modelUrl: worldLibraryAssets.modelUrl,
        previewImageUrl: worldLibraryAssets.previewImageUrl,
        manifestUrl: worldLibraryAssets.manifestUrl,
        collisionType: worldLibraryAssets.collisionType,
        instancable: worldLibraryAssets.instancable,
        boundsJson: worldLibraryAssets.boundsJson,
        metadataJson: worldLibraryAssets.metadataJson,
      })
      .from(userWorldAssets)
      .innerJoin(worldLibraryAssets, eq(userWorldAssets.assetId, worldLibraryAssets.id))
      .where(eq(userWorldAssets.userId, userId));

    return NextResponse.json({
      assets: owned.map((a) => ({
        id: a.assetId,
        ownershipId: a.id,
        slug: a.slug,
        name: storefrontForModel(a.modelUrl)?.name??a.name,
        category: a.category,
        modelUrl: a.modelUrl,
        previewImageUrl: a.previewImageUrl,
        manifestUrl: a.manifestUrl,
        collisionType: a.collisionType,
        instancable: a.instancable,
        boundsJson: a.boundsJson,
        memberBuilding: readMemberBuildingCapability(a.metadataJson),
        licenseScope: a.licenseScope,
        remainingPlacements: a.remainingPlacements,
        purchasedAt: a.purchasedAt?.toISOString(),
      })),
    },{headers:{"Cache-Control":"private, no-store"}});
  } catch (e) {
    console.error("[api/world-assets/me GET]", e);
    return NextResponse.json({ error: "Failed to load owned assets" }, { status: 500 });
  }
}

