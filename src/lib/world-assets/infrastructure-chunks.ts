import {
  getFreeInfrastructureAsset,
} from "./free-infrastructure";

import {
  positionToChunkKey,
} from "../world-engine/chunk-utils";

export function validateInfrastructureChunks(
  chunks: unknown,
  allowSerialized = false
): string | null {
  if (!Array.isArray(chunks)) {
    return "Invalid world chunks";
  }

  const keyCounts = new Map<string, number>();
  const infrastructureKeys = new Set<string>();

  for (const chunk of chunks) {
    if (
      !chunk ||
      typeof chunk !== "object" ||
      Array.isArray(chunk)
    ) {
      return "Invalid world chunk";
    }

    let items = chunk.placementsJson;

    if (allowSerialized && typeof items === "string") {
      try {
        items = JSON.parse(items);
      } catch {
        return "Invalid stored placement JSON";
      }
    }

    if (!Array.isArray(items)) {
      return "Invalid placement array";
    }

    const key = String(chunk.chunkKey ?? "").slice(0, 20);

    keyCounts.set(key, (keyCounts.get(key) ?? 0) + 1);

    for (const item of items) {
      if (
        !item ||
        typeof item !== "object" ||
        typeof item.assetId !== "string" ||
        !item.assetId.trim()
      ) {
        return "Invalid asset placement";
      }

      if (!item.assetId.startsWith("builtin-infrastructure:")) {
        continue;
      }

      if (!getFreeInfrastructureAsset(item.assetId)) {
        return "Unknown infrastructure asset";
      }

      if (
        !Array.isArray(item.position) ||
        item.position.length !== 3 ||
        !item.position.every(
          (value: unknown) =>
            typeof value === "number" &&
            Number.isFinite(value)
        )
      ) {
        return "Invalid infrastructure position";
      }

      const expected = positionToChunkKey(
        item.position[0],
        item.position[2]
      );

      if (
        typeof chunk.chunkKey !== "string" ||
        chunk.chunkKey !== expected
      ) {
        return "Infrastructure chunk coordinate mismatch";
      }

      infrastructureKeys.add(expected);
    }
  }

  for (const key of infrastructureKeys) {
    if ((keyCounts.get(key) ?? 0) > 1) {
      return "Duplicate infrastructure chunk key";
    }
  }

  return null;
}
