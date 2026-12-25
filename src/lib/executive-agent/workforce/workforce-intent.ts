/**
 * Advisory workforce intent recognition.
 * Does not grant permissions or authorize mutations.
 */
export function isWorkforceIntelligenceRequest(
  prompt: string
): boolean {
  const p = prompt
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, " ")
    .trim();

  if (!p) return false;

  const workforce =
    /\b(workforce|agent roster|agent inventory|agent directory|agent staffing|agent coverage)\b/;

  const agents =
    /\b(agents?|npcs?|ai assistants?|digital employees?)\b/;

  const buildings =
    /\b(buildings?|studios?|towers?|stadium|troo\s*town|true\s*town)\b/;

  const assignment =
    /\b(assign(?:ed|ment|ments)?|unassigned|staffed|unstaffed|coverage|stationed|occupancy|need|needs|missing|without)\b/;

  const inventory =
    /\b(how many|list|show|inventory|roster|directory|count|which|who|all|status|report|overview)\b/;

  const visual =
    /\b(glbs?|avatars?|portraits?|profile images?|profile pictures?|3d characters?|characters?|animations?)\b/;

  if (workforce.test(p)) return true;

  if (/\bagent\s*(?:&|and)\s*building command center\b/.test(p)) {
    return true;
  }

  if (agents.test(p) && assignment.test(p)) {
    return true;
  }

  if (agents.test(p) && visual.test(p)) {
    return true;
  }

  if (buildings.test(p) && assignment.test(p)) {
    return true;
  }

  if (buildings.test(p) && agents.test(p)) {
    return true;
  }

  if (agents.test(p) && inventory.test(p)) {
    return true;
  }

  if (
    /\b(troo\s*town|true\s*town)\b/.test(p) &&
    inventory.test(p)
  ) {
    return true;
  }

  return false;
}
