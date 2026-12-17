/**
 * Built-in infrastructure usage entitlements.
 *
 * These entries are not marketplace ownership records,
 * transferable assets, NFTs, or commercial building licenses.
 */

const definitions = [
  ["street", "Street", "Roads", "Two-lane asphalt road"],
  ["sidewalk", "Sidewalk", "Roads", "Concrete pedestrian pavement"],
  ["parkinglot", "Parking Lot", "Roads", "Marked parking spaces"],
  ["lightpost", "Streetlight", "Lighting", "Functional street lighting"],
  ["bench", "Park Bench", "Furniture", "Outdoor seating"],
  ["lake", "Lake", "Water", "Large animated water feature"],
  ["pond", "Pond", "Water", "Small landscaped water feature"],
  ["bridge", "Bridge", "Roads", "Roadway bridge segment"],
  ["foundation", "Building Foundation", "Terrain", "Level building platform"],
] as const;

export type InfrastructureType =
  typeof definitions[number][0];

export const FREE_INFRASTRUCTURE_ASSETS = Object.freeze(
  definitions.map(([type, name, group, description]) =>
    Object.freeze({
      id: `builtin-infrastructure:${type}`,
      slug: `builtin-infrastructure-${type}`,
      type,
      name,
      group,
      description,
      category: "infrastructure",
      modelUrl: `procedural:infrastructure:${type}`,
      entitlement: "builtin_usage",
      defaultScale: 1,
      price: 0,
    } as const)
  )
);

export function getFreeInfrastructureAsset(assetId: unknown) {
  if (typeof assetId !== "string") return undefined;

  return FREE_INFRASTRUCTURE_ASSETS.find(
    asset => asset.id === assetId
  );
}

export function isFreeInfrastructureAssetId(
  assetId: unknown
): boolean {
  return getFreeInfrastructureAsset(assetId) !== undefined;
}
