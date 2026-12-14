/**
 * Signed OAuth state for agent plugin flows.
 */
import jwt from "jsonwebtoken";

function resolveStateSecret(): string {
  const secret =
    process.env.AGENT_PLUGIN_OAUTH_STATE_SECRET?.trim() ||
    process.env.JWT_SECRET?.trim();

  if (secret) return secret;

  if (process.env.NODE_ENV === "production") {
    throw new Error("OAuth state signing secret is required");
  }

  return "fallback-secret";
}

export type AgentPluginOAuthStatePayload = {
  userId: string;
  agentId: string;
  returnTo?: string;
  skipperChallenge?: string;
  skipperSessionBinding?: string;
};

function isValidState(
  value: unknown
): value is AgentPluginOAuthStatePayload {
  if (!value || typeof value !== "object") return false;

  const p = value as Record<string, unknown>;

  return (
    typeof p.userId === "string" &&
    /^[1-9][0-9]*$/.test(p.userId) &&
    Number.isSafeInteger(Number(p.userId)) &&
    typeof p.agentId === "string" &&
    p.agentId.length > 0 &&
    p.agentId.length <= 36 &&
    p.agentId.trim() === p.agentId &&
    (p.returnTo === undefined ||
      typeof p.returnTo === "string") &&
    (p.skipperChallenge === undefined ||
      (typeof p.skipperChallenge === "string" &&
        /^[A-Za-z0-9_-]{43}$/.test(p.skipperChallenge))) &&
    (p.skipperSessionBinding === undefined ||
      (typeof p.skipperSessionBinding === "string" &&
        /^[A-Za-z0-9_-]{43}$/.test(p.skipperSessionBinding)))
  );
}

export function createAgentPluginOAuthState(
  payload: AgentPluginOAuthStatePayload
): string {
  if (!isValidState(payload)) {
    throw new Error("Invalid OAuth state payload");
  }

  return jwt.sign(payload, resolveStateSecret(), {
    algorithm: "HS256",
    expiresIn: "10m",
  });
}

export function verifyAgentPluginOAuthState(
  token: string
): AgentPluginOAuthStatePayload | null {
  const secret = resolveStateSecret();

  try {
    const payload = jwt.verify(token, secret, {
      algorithms: ["HS256"],
      maxAge: "10m",
    });

    if (!isValidState(payload)) return null;

    const claims = payload as
      AgentPluginOAuthStatePayload & jwt.JwtPayload;

    if (typeof claims.exp !== "number" ||
        typeof claims.iat !== "number") return null;

    return payload;
  } catch {
    return null;
  }
}
