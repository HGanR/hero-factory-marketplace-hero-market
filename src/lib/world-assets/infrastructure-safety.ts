import {
  getFreeInfrastructureAsset,
  type InfrastructureType,
} from "./free-infrastructure";
import { terrainHeight } from "../world-engine/terrain";

import type { Placement } from "../world-engine/chunk-utils";

export const INFRASTRUCTURE_LIMITS = Object.freeze({
  maxPlacements: 250,
  minScale: 0.25,
  maxScale: 5,
  worldHalfSize: 100,
  minElevation: -20,
  maxElevation: 40,
  gridSize: 1,
  rotationStep: Math.PI / 12,
});

const FOOTPRINTS: Record<
  InfrastructureType,
  readonly [number, number]
> = {
  street: [8.6, 20],
  sidewalk: [6, 11.6],
  parkinglot: [18.6, 16.6],
  lightpost: [2.8, 0.7],
  bench: [0.8, 1.4],
  lake: [39, 39],
  pond: [13, 13],
  bridge: [8.4, 20],
  foundation: [20, 20],
};

type ReservedZone = { boundsJson: unknown };

type StrictBounds = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
};

function finiteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function parseInfrastructureBounds(
  value: unknown
): StrictBounds | null {
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }

  if (!value || typeof value !== "object" ||
      Array.isArray(value)) {
    return null;
  }

  const b = value as Record<string, unknown>;

  const explicitKeys = [
    "minX", "maxX", "minZ", "maxZ"
  ];

  const hasExplicitBounds = explicitKeys.some(
    key => Object.prototype.hasOwnProperty.call(b, key)
  );

  let result: StrictBounds;

  if (hasExplicitBounds) {
    const { minX, maxX, minZ, maxZ } = b;

    if (
      !finiteNumber(minX) ||
      !finiteNumber(maxX) ||
      !finiteNumber(minZ) ||
      !finiteNumber(maxZ)
    ) {
      return null;
    }

    result = { minX, maxX, minZ, maxZ };
  } else {
    const { centerX, centerZ, width, length } = b;

    if (
      !finiteNumber(centerX) ||
      !finiteNumber(centerZ) ||
      !finiteNumber(width) ||
      !finiteNumber(length) ||
      width <= 0 ||
      length <= 0
    ) {
      return null;
    }

    result = {
      minX: centerX - width / 2,
      maxX: centerX + width / 2,
      minZ: centerZ - length / 2,
      maxZ: centerZ + length / 2,
    };
  }

  if (
    !Object.values(result).every(Number.isFinite) ||
    result.minX >= result.maxX ||
    result.minZ >= result.maxZ
  ) {
    return null;
  }

  return result;
}


function finiteTriple(value: unknown):
  value is [number, number, number] {
  return Array.isArray(value) &&
    value.length === 3 &&
    value.every(v =>
      typeof v === "number" && Number.isFinite(v)
    );
}

export function infrastructureFootprint(
  placement: Placement
) {
  const asset = getFreeInfrastructureAsset(placement.assetId);
  if (!asset) return null;

  const [width, length] = FOOTPRINTS[asset.type];
  const [x, , z] = placement.position;
  const angle = placement.rotation[1];

  const w = width * placement.scale[0] / 2;
  const d = length * placement.scale[2] / 2;

  const c = Math.abs(Math.cos(angle));
  const s = Math.abs(Math.sin(angle));

  const halfX = w * c + d * s;
  const halfZ = w * s + d * c;

  return {
    minX: x - halfX,
    maxX: x + halfX,
    minZ: z - halfZ,
    maxZ: z + halfZ,
  };
}

export function validateInfrastructurePlacement(
  placement: Placement,
  reservedZones: ReservedZone[]
): string | null {
  const asset = getFreeInfrastructureAsset(placement.assetId);
  if (!asset) return "Unknown infrastructure asset";

  if (
    !finiteTriple(placement.position) ||
    !finiteTriple(placement.rotation) ||
    !finiteTriple(placement.scale)
  ) {
    return "Invalid infrastructure transformation";
  }

  if (
    typeof placement.id !== "string" ||
    !placement.id.trim() ||
    placement.id.length > 80
  ) {
    return "Invalid infrastructure placement ID";
  }

  if (placement.ownerLayer !== "user") {
    return "Invalid infrastructure ownership layer";
  }

  if (placement.interior !== undefined) {
    return "Infrastructure does not support building interiors";
  }

  const limits = INFRASTRUCTURE_LIMITS;

  if (placement.scale.some(v =>
    v < limits.minScale || v > limits.maxScale
  )) {
    return "Infrastructure scale must be between 0.25 and 5";
  }

  if (
    Math.abs(placement.rotation[0]) > 0.000001 ||
    Math.abs(placement.rotation[2]) > 0.000001 ||
    Math.abs(placement.rotation[1]) > Math.PI * 2 + 0.000001
  ) {
    return "Infrastructure requires horizontal rotation";
  }

  if (
    placement.position[1] < limits.minElevation ||
    placement.position[1] > limits.maxElevation
  ) {
    return "Infrastructure elevation exceeds world limits";
  }

  const footprint = infrastructureFootprint(placement);
  if (!footprint) return "Invalid infrastructure footprint";

  if (
    footprint.minX < -limits.worldHalfSize ||
    footprint.maxX > limits.worldHalfSize ||
    footprint.minZ < -limits.worldHalfSize ||
    footprint.maxZ > limits.worldHalfSize
  ) {
    return "Infrastructure extends beyond world boundaries";
  }

  for (const zone of reservedZones) {
    const bounds = parseInfrastructureBounds(zone.boundsJson);

    if (!bounds) {
      return "Invalid reserved zone boundaries";
    }

    if (
      footprint.minX <= bounds.maxX &&
      footprint.maxX >= bounds.minX &&
      footprint.minZ <= bounds.maxZ &&
      footprint.maxZ >= bounds.minZ
    ) {
      return "Infrastructure intersects a reserved zone";
    }
  }

  return null;
}

export function validateInfrastructureCollection(
  placements: Placement[],
  reservedZones: ReservedZone[]
): string | null {
  for (const placement of placements) {
    if (
      typeof placement?.assetId === "string" &&
      placement.assetId.startsWith("builtin-infrastructure:") &&
      !getFreeInfrastructureAsset(placement.assetId)
    ) {
      return "Unknown infrastructure asset";
    }
  }

  const infrastructure = placements.filter(p =>
    getFreeInfrastructureAsset(p?.assetId)
  );

  if (
    infrastructure.length >
    INFRASTRUCTURE_LIMITS.maxPlacements
  ) {
    return "Maximum 250 infrastructure placements per world";
  }

  const ids = new Set<string>();

  for (const placement of infrastructure) {
    if (ids.has(placement.id)) {
      return "Duplicate infrastructure placement ID";
    }

    ids.add(placement.id);

    const error = validateInfrastructurePlacement(
      placement,
      reservedZones
    );

    if (error) return error;
  }

  return null;
}

export function snapInfrastructurePosition(value: number) {
  const grid = INFRASTRUCTURE_LIMITS.gridSize;
  return Math.round(value / grid) * grid;
}

export function snapInfrastructureRotation(value: number) {
  const step = INFRASTRUCTURE_LIMITS.rotationStep;
  const snapped = Math.round(value / step) * step;
  return ((snapped % (2 * Math.PI)) + 2 * Math.PI) %
    (2 * Math.PI);
}

export function infrastructureTerrainElevation(
  placement: Placement,
  seed: number
): number {
  const bounds = infrastructureFootprint(placement);

  if (!bounds) {
    return terrainHeight(
      placement.position[0],
      placement.position[2],
      seed
    );
  }

  let highest = -Infinity;

  const stepsX = Math.max(
    1, Math.ceil((bounds.maxX - bounds.minX) / 2)
  );

  const stepsZ = Math.max(
    1, Math.ceil((bounds.maxZ - bounds.minZ) / 2)
  );

  for (let ix = 0; ix <= stepsX; ix++) {
    for (let iz = 0; iz <= stepsZ; iz++) {
      const x = bounds.minX +
        (bounds.maxX - bounds.minX) * ix / stepsX;

      const z = bounds.minZ +
        (bounds.maxZ - bounds.minZ) * iz / stepsZ;

      highest = Math.max(
        highest,
        terrainHeight(x, z, seed)
      );
    }
  }

  return highest + 0.05;
}
