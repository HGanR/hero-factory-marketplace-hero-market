import {
  validateInfrastructureChunks,
} from "@/lib/world-assets/infrastructure-chunks";
import {
  validateInfrastructureCollection,
} from "@/lib/world-assets/infrastructure-safety";
import type { Placement as InfrastructurePlacement } from "@/lib/world-engine/chunk-utils";
import { worldReservedZones } from "@/lib/db/schema.worlds";
import { isFreeInfrastructureAssetId } from "@/lib/world-assets/free-infrastructure";
/**
 * POST /api/worlds/[worldId]/publish — Publish draft to public version
 * Owner or admin only. Copies draft placements into published version.
 */
import { NextRequest, NextResponse } from "next/server";
import { eq, and, inArray, sql, or, isNull } from "drizzle-orm";
import { getDb, withIsolatedDb } from "@/lib/db";
import { worlds, worldVersions, worldChunkPlacements, userWorldAssets } from "@/lib/db/schema.worlds";
import { getAuthedUserId } from "@/lib/api/auth";
import { verifyToken } from "@/lib/auth";
import { emitPlatformEvent } from "@/lib/workflow-engine/emit-platform-event";
import crypto from "crypto";

function generateId(): string {
  return crypto.randomUUID();
}

function normalizeAddress(addr: string | null | undefined): string | null {
  if (!addr || typeof addr !== "string") return null;
  const a = addr.trim().toLowerCase();
  return a.startsWith("0x") && a.length === 42 ? a : null;
}

async function isOwnerOrAdmin(
  request: NextRequest,
  world: { id: string; ownerId: number; ownerWallet: string | null }
): Promise<{ ok: true; userId: number } | { ok: false; status: number }> {
  const userId = await getAuthedUserId();
  if (userId !== null && userId === world.ownerId) {
    return { ok: true, userId };
  }
  const walletHeader = request.headers.get("x-wallet-address");
  const signature = request.headers.get("x-wallet-signature");
  const signedMessage = request.headers.get("x-wallet-message");
  const connectedWallet = normalizeAddress(walletHeader);
  if (
    world.ownerWallet &&
    connectedWallet &&
    normalizeAddress(world.ownerWallet) === connectedWallet
  ) {
    if (!signature || !signedMessage) {
      return { ok: false, status: 401 };
    }
    const { verifyWorldWalletSignature } = await import("@/lib/world-wallet-auth");
    if (!verifyWorldWalletSignature(world.id, connectedWallet, signedMessage, signature)) {
      return { ok: false, status: 401 };
    }
    return { ok: true, userId: userId ?? 0 };
  }
  const adminToken = request.cookies.get("admin-token")?.value;
  if (adminToken) {
    const decoded = verifyToken(adminToken);
    if (decoded?.isAdmin && decoded?.userId) {
      return { ok: true, userId: decoded.userId as number };
    }
  }
  return { ok: false, status: userId ? 403 : 401 };
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ worldId: string }> }
) {
  try {
    const { worldId } = await params;
    const db = await getDb();

    const [world] = await db.select().from(worlds).where(eq(worlds.id, worldId)).limit(1);
    if (!world || world.status === "archived") return NextResponse.json({ error: "World not found" }, { status: 404 });

    const auth = await isOwnerOrAdmin(request, { ...world, id: worldId });
    if (!auth.ok) {
      return NextResponse.json(
        { error: auth.status === 401 ? "Unauthorized" : "Forbidden" },
        { status: auth.status }
      );
    }

    if (request.headers.get("origin") !== new URL(request.url).origin) {
      return NextResponse.json(
        { error: "Same-origin request required" },
        { status: 403 }
      );
    }

    const result = await withIsolatedDb(isolated => isolated.transaction(async tx => {
    await tx.execute(sql`SELECT id FROM marketplace_users WHERE id = ${world.ownerId} FOR UPDATE`);
    const [draftVersion] = await tx
      .select()
      .from(worldVersions)
      .where(
        and(eq(worldVersions.worldId, worldId), eq(worldVersions.versionType, "draft"))
      )
      .limit(1);

    if (!draftVersion) {
      return NextResponse.json(
        { error: "No draft version found. Save a draft first." },
        { status: 400 }
      );
    }

    const draftChunks = await tx
      .select()
      .from(worldChunkPlacements)
      .where(eq(worldChunkPlacements.worldVersionId, draftVersion.id));

    const chunkError = validateInfrastructureChunks(
      draftChunks, true
    );

    if (chunkError) {
      return NextResponse.json(
        { error: chunkError },
        { status: 400 }
      );
    }

    const infrastructurePlacements: InfrastructurePlacement[] = [];
      const placementIdCounts = new Map<string, number>();
      const counts = new Map<string,number>();
    for (const chunk of draftChunks) {
      const items = typeof chunk.placementsJson === "string" ? JSON.parse(chunk.placementsJson) : chunk.placementsJson;
      if (!Array.isArray(items)) throw new Error("Invalid stored placements");
      for (const p of items) {
        if (!p || typeof p.assetId !== "string" || !p.assetId.trim()) {
          return NextResponse.json(
            {error:"Invalid stored asset placement"},
            {status:400}
          );
        }
        if (typeof p.id === "string") {
          placementIdCounts.set(
            p.id,
            (placementIdCounts.get(p.id) ?? 0) + 1
          );
        }

        if (isFreeInfrastructureAssetId(p.assetId)) {
          infrastructurePlacements.push(p);
          continue;
        }
        counts.set(p.assetId,(counts.get(p.assetId) ?? 0)+1);
      }
    }
    if (infrastructurePlacements.length) {
        const zones = await tx
          .select({ boundsJson: worldReservedZones.boundsJson })
          .from(worldReservedZones)
          .where(or(
            eq(worldReservedZones.worldId, worldId),
            isNull(worldReservedZones.worldId)
          ));

        const duplicateId = infrastructurePlacements.some(
          placement => (placementIdCounts.get(placement.id) ?? 0) > 1
        );

        const infrastructureError = duplicateId
          ? "Duplicate infrastructure placement ID"
          : validateInfrastructureCollection(
              infrastructurePlacements,
              zones
            );

        if (infrastructureError) {
          return NextResponse.json(
          { error: infrastructureError },
          { status: 403 }
        );
        }
      }

      if (counts.size) {
      const grants = await tx.select().from(userWorldAssets).where(and(eq(userWorldAssets.userId,world.ownerId),inArray(userWorldAssets.assetId,[...counts.keys()])));
      for (const assetId of counts.keys()) {
        if (!grants.some(grant => grant.assetId === assetId)) {
          return NextResponse.json(
            {error:"Asset not owned: " + assetId},
            {status:403}
          );
        }
      }
      for (const grant of grants) {
        if (grant.licenseScope !== "quantity_based") continue;
        if (auth.userId !== world.ownerId || (counts.get(grant.assetId) ?? 0) > (grant.remainingPlacements ?? 0)) return NextResponse.json({error:"Restricted placement allowance exceeded"},{status:403});
        const other = await tx.select({placements:worldChunkPlacements.placementsJson,worldId:worldVersions.worldId}).from(worldChunkPlacements).innerJoin(worldVersions,eq(worldVersions.id,worldChunkPlacements.worldVersionId)).innerJoin(worlds,eq(worlds.id,worldVersions.worldId)).where(eq(worlds.ownerId,world.ownerId));
        for (const row of other) {
          if (row.worldId === worldId) continue;
          const items = typeof row.placements === "string" ? JSON.parse(row.placements) : row.placements;
          if (!Array.isArray(items) || items.some(p=>p?.assetId===grant.assetId)) return NextResponse.json({error:"Restricted asset already placed in another world"},{status:403});
        }
      }
    }
    let [publishedVersion] = await tx
      .select()
      .from(worldVersions)
      .where(
        and(eq(worldVersions.worldId, worldId), eq(worldVersions.versionType, "published"))
      )
      .limit(1);

    if (!publishedVersion) {
      const versionId = generateId();
      await tx.insert(worldVersions).values({
        id: versionId,
        worldId,
        versionType: "published",
        versionNumber: 1,
      });
      [publishedVersion] = await tx
        .select()
        .from(worldVersions)
        .where(eq(worldVersions.id, versionId))
        .limit(1);
    }

    if (!publishedVersion) {
      return NextResponse.json({ error: "Failed to create published version" }, { status: 500 });
    }

    await tx
      .delete(worldChunkPlacements)
      .where(eq(worldChunkPlacements.worldVersionId, publishedVersion.id));

    for (const chunk of draftChunks) {
      await tx.insert(worldChunkPlacements).values({
        id: generateId(),
        worldVersionId: publishedVersion.id,
        chunkKey: chunk.chunkKey,
        placementsJson: chunk.placementsJson,
      });
    }

    await tx
      .update(worlds)
      .set({ status: "published", updatedAt: new Date() })
      .where(and(eq(worlds.id, worldId), eq(worlds.status, world.status)));

    return {publishedVersion,draftChunks};
    }));
    if (result instanceof NextResponse) return result;
    const {publishedVersion,draftChunks} = result;
    try {
      await emitPlatformEvent(
        "world_published",
        {
          worldId,
          worldName: world.name,
          versionId: publishedVersion.id,
          chunkCount: draftChunks.length,
          ownerId: world.ownerId,
        },
        auth.userId
      );
    } catch {
      // Don't fail publish if event emission fails
    }

    const baseUrl =
      request.nextUrl?.origin ??
      process.env.NEXT_PUBLIC_APP_URL ??
      (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null);
    const shareUrl = baseUrl ? `${baseUrl}/worlds/${worldId}` : null;

    return NextResponse.json({
      success: true,
      versionId: publishedVersion.id,
      chunkCount: draftChunks.length,
      shareUrl,
    });
  } catch (e) {
    console.error("[api/worlds/[worldId]/publish POST]", e);
    return NextResponse.json({ error: "Failed to publish" }, { status: 500 });
  }
}
