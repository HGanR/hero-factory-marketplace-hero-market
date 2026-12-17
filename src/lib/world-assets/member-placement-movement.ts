import type { Placement } from "@/lib/world-engine/chunk-utils";
import { terrainHeight } from "@/lib/world-engine/terrain";
import { isInReservedZone } from "@/lib/world-engine/reserved-zone";
import { getFreeInfrastructureAsset } from "./free-infrastructure";
import {
  snapInfrastructurePosition,
  infrastructureTerrainElevation,
  validateInfrastructureCollection,
} from "./infrastructure-safety";

type ReservedZones = Parameters<typeof isInReservedZone>[2];

export function moveMemberPlacement(
  placements: Placement[],
  placementId: string,
  x: number,
  z: number,
  terrainSeed: number,
  reservedZones: ReservedZones,
  ownedAssetIds: ReadonlySet<string>,
  gridSnap = true,
): { placements: Placement[]; error: string | null } {
  const reject = (error: string) => ({ placements, error });

  const current = placements.find(p => p.id === placementId);

  if (!current || current.ownerLayer !== "user") {
    return reject("This object cannot be moved.");
  }

  if (!ownedAssetIds.has(current.assetId)) {
    return reject("Asset usage permission is required.");
  }

  if (!Number.isFinite(x) || !Number.isFinite(z)) {
    return reject("Invalid movement coordinates.");
  }

  if (gridSnap) {
    x = snapInfrastructurePosition(x);
    z = snapInfrastructurePosition(z);
  }

  if (Math.abs(x) > 100 || Math.abs(z) > 100) {
    return reject("World boundary reached.");
  }

  if (isInReservedZone(x, z, reservedZones)) {
    return reject("Reserved platform area.");
  }

  const next: Placement = {
    ...current,
    position: [x, terrainHeight(x, z, terrainSeed), z],
  };

  if (getFreeInfrastructureAsset(current.assetId)) {
    next.position[1] =
      infrastructureTerrainElevation(next, terrainSeed);
  }

  if (!Number.isFinite(next.position[1])) {
    return reject("Invalid terrain elevation.");
  }

  const updated = placements.map(p =>
    p.id === placementId ? next : p
  );

  const error = validateInfrastructureCollection(
    updated,
    reservedZones
  );

  if (error) return reject(error);

  return { placements: updated, error: null };
}
