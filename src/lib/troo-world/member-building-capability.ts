/** Member marketplace capability metadata; independent of official Green Terrain assets. */
export type MemberBuildingCapability = {
  version: 1;
  hud: true;
  interior: true;
  agentAssignment: true;
};

export function readMemberBuildingCapability(metadata: unknown): MemberBuildingCapability | null {
  if (!metadata || typeof metadata !== "object") return null;
  const value = (metadata as Record<string, unknown>).memberBuilding;
  if (!value || typeof value !== "object") return null;
  const c = value as Record<string, unknown>;
  if (c.version !== 1 || c.hud !== true || c.interior !== true || c.agentAssignment !== true) return null;
  return { version: 1, hud: true, interior: true, agentAssignment: true };
}
