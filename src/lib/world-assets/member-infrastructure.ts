/** Included environment objects only; never infer eligibility from catalog price or category. */
const definitions = [
  ["street", "Street"], ["sidewalk", "Sidewalk"], ["parkinglot", "Parking Lot"],
  ["lake", "Lake"], ["pond", "Pond"], ["bench", "Bench"], ["lightpost", "Light Post"],
] as const;
export const MEMBER_INFRASTRUCTURE = definitions.map(([type,name]) => ({
  id: "included-infrastructure:" + type, slug: "included-" + type,
  name, category: "infrastructure", modelUrl: "procedural:" + type, type,
}));
export function memberInfrastructure(id: string) {
  return MEMBER_INFRASTRUCTURE.find(asset => asset.id === id);
}
