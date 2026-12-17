import {
  validateInfrastructureChunks,
} from "@/lib/world-assets/infrastructure-chunks";
import {
  validateInfrastructureCollection,
} from "@/lib/world-assets/infrastructure-safety";
import type { Placement as InfrastructurePlacement } from "@/lib/world-engine/chunk-utils";
import { worldReservedZones } from "@/lib/db/schema.worlds";
import { isFreeInfrastructureAssetId } from "@/lib/world-assets/free-infrastructure";
import {validatePlacementInteriors,INTERIOR_MODELS} from '@/lib/world-assets/interior';
/**
 * PUT /api/worlds/[worldId]/draft — Save draft chunk placements
 * Owner or admin only. Does not affect published version.
 */
import { NextRequest, NextResponse } from "next/server";
import { eq, and, inArray, sql, or, isNull } from "drizzle-orm";
import { getDb, withIsolatedDb } from "@/lib/db";
import {
  worlds,
  worldVersions,
  worldChunkPlacements,
  userWorldAssets,
  worldLibraryAssets,
} from "@/lib/db/schema.worlds";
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

export async function PUT(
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

    let body: { chunks?: Array<{ chunkKey: string; placementsJson: unknown }> };
    try {
      if(request.headers.get('origin')!==new URL(request.url).origin)return NextResponse.json({error:'Same-origin request required'},{status:403});
      const text=await request.text();
      if(text.length>3000000)return NextResponse.json({error:'World draft exceeds 3 MB. Use smaller wall images.'},{status:413});
      body = JSON.parse(text);
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { error: "Invalid draft body" },
        { status: 400 }
      );
    }

    const chunks = body.chunks ?? [];
    if (!Array.isArray(chunks)) {
      return NextResponse.json({ error: "chunks must be an array" }, { status: 400 });
    }

    if(chunks.length>400)return NextResponse.json({error:'Too many world chunks'},{status:400});

    const chunkError = validateInfrastructureChunks(chunks);

    if (chunkError) {
      return NextResponse.json(
        { error: chunkError },
        { status: 400 }
      );
    }

    const supported=await db.select({id:worldLibraryAssets.id,modelUrl:worldLibraryAssets.modelUrl}).from(worldLibraryAssets).where(inArray(worldLibraryAssets.modelUrl,INTERIOR_MODELS));
    try{validatePlacementInteriors(chunks,new Map(supported.map(a=>[a.id,a.modelUrl])));}
    catch(error){return NextResponse.json({error:error instanceof Error?error.message:'Invalid interior'},{status:400});}
    // Serialize saves for each owner's worlds, including simultaneous requests.
    const rejected = await withIsolatedDb(isolated => isolated.transaction(async tx => {
      await tx.execute(sql`SELECT id FROM marketplace_users WHERE id = ${world.ownerId} FOR UPDATE`);
      const infrastructurePlacements: InfrastructurePlacement[] = [];
      const placementIdCounts = new Map<string, number>();
      const counts = new Map<string, number>();
      for (const chunk of chunks) {
        if (!Array.isArray(chunk.placementsJson)) return "Invalid placement array";
        for (const p of chunk.placementsJson) {
          if (!p || typeof p !== "object" || typeof p.assetId !== "string" || !p.assetId.trim()) return "Invalid asset placement";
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
          counts.set(p.assetId, (counts.get(p.assetId) ?? 0) + 1);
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
          return infrastructureError;
        }
      }

      if (counts.size) {
        const owned = await tx.select().from(userWorldAssets).where(and(eq(userWorldAssets.userId, world.ownerId), inArray(userWorldAssets.assetId, [...counts.keys()])));
        for (const [id, count] of counts) {
          const grants = owned.filter(a => a.assetId === id);
          if (!grants.length) return "Asset not owned: " + id;
          if (!grants.some(a => a.licenseScope === "quantity_based")) continue;
          if (auth.userId !== world.ownerId) return "Restricted asset requires owner session";
          const limit = Math.min(...grants.filter(a => a.licenseScope === "quantity_based").map(a => a.remainingPlacements ?? 0));
          if (count > limit) return "Placement allowance exceeded";
          const other = await tx.select({placements:worldChunkPlacements.placementsJson,worldId:worldVersions.worldId}).from(worldChunkPlacements).innerJoin(worldVersions,eq(worldVersions.id,worldChunkPlacements.worldVersionId)).innerJoin(worlds,eq(worlds.id,worldVersions.worldId)).where(eq(worlds.ownerId,world.ownerId));
          for (const row of other) {
            if (row.worldId === worldId) continue;
            const items = typeof row.placements === "string" ? JSON.parse(row.placements) : row.placements;
            if (!Array.isArray(items)) return "Invalid stored placements";
            if (items.some(p => p?.assetId === id)) return "Restricted asset already placed in another world";
          }
        }
      }
    let [draftVersion] = await tx
      .select()
      .from(worldVersions)
      .where(
        and(eq(worldVersions.worldId, worldId), eq(worldVersions.versionType, "draft"))
      )
      .limit(1);

    if (!draftVersion) {
      const versionId = generateId();
      const [latestPublished] = await tx
        .select()
        .from(worldVersions)
        .where(
          and(eq(worldVersions.worldId, worldId), eq(worldVersions.versionType, "published"))
        )
        .limit(1);
      const nextVersion = (latestPublished?.versionNumber ?? 0) + 1;

      await tx.insert(worldVersions).values({
        id: versionId,
        worldId,
        versionType: "draft",
        versionNumber: nextVersion,
      });
      [draftVersion] = await tx
        .select()
        .from(worldVersions)
        .where(eq(worldVersions.id, versionId))
        .limit(1);
    }

    if (!draftVersion) {
      throw new Error("Failed to resolve draft version");
    }

      await tx.delete(worldChunkPlacements).where(eq(worldChunkPlacements.worldVersionId, draftVersion.id));
      for (const chunk of chunks) {
        const chunkKey = String(chunk.chunkKey ?? "").slice(0,20);
        if (!chunkKey) continue;
        await tx.insert(worldChunkPlacements).values({id:generateId(),worldVersionId:draftVersion.id,chunkKey,placementsJson:chunk.placementsJson as unknown[]});
      }
      return {versionId:draftVersion.id};
    }));
    if (typeof rejected === "string") return NextResponse.json({error:rejected},{status:403});

    try {
      await emitPlatformEvent(
        "world_draft_saved",
        { worldId, versionId: rejected.versionId, chunkCount: chunks.length },
        auth.userId
      );
    } catch {
      // Don't fail save if event emission fails
    }

    return NextResponse.json({
      success: true,
      versionId: rejected.versionId,
      chunkCount: chunks.length,
    });
  } catch (e) {
    console.error("[api/worlds/[worldId]/draft PUT]", e);
    return NextResponse.json({ error: "Failed to save draft" }, { status: 500 });
  }
}

