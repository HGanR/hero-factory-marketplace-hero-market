import { eq, and } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { agentPluginCredentials } from "@/lib/db/schema";
import { encryptToken, decryptToken } from "@/lib/social/encrypt";
import { getGoogleAgentClientId, getGoogleAgentClientSecret } from "@/lib/agent-plugins/google-config";
import { sanitizeTokenRefreshErrorForStorage } from "@/lib/agent-plugins/google-api-errors";

import { getSkipperGoogleConfig } from "@/lib/executive-agent/skipper-google-config";

async function matchesMailbox(token: string, mailbox: string): Promise<boolean> {
  try {
    const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
      headers: { Authorization: `Bearer ${token}` }, cache: "no-store",
    });
    const profile = await res.json() as { emailAddress?: string };
    return res.ok && profile.emailAddress?.trim().toLowerCase() === mailbox.trim().toLowerCase();
  } catch { return false; }
}

const PROVIDER_GOOGLE = "google";
const PROVIDER_SKIPPER_GOOGLE = "skipper_google";

/**
 * OAuth tokens for agent plugins are keyed strictly by `agentId`.
 * Never mix tokens across agents — all reads/writes filter `agentId` + `provider`.
 */
export async function getValidGoogleAccessTokenForAgent(agentId: string): Promise<string | null> {
  const skipperId = process.env.SKIPPER_OUTREACH_AGENT_ID?.trim();
  if (skipperId && agentId === skipperId) return null;
  return resolveGoogleAccessToken(agentId, null);
}

export async function getValidSkipperGoogleAccessToken(): Promise<string | null> {
  const config = getSkipperGoogleConfig();
  return resolveGoogleAccessToken(config.agentId, config);
}

async function resolveGoogleAccessToken(
  agentId: string,
  dedicated: ReturnType<typeof getSkipperGoogleConfig> | null,
): Promise<string | null> {
  const provider = dedicated
    ? PROVIDER_SKIPPER_GOOGLE
    : PROVIDER_GOOGLE;

  const db = await getDb();
  const [row] = await db
    .select()
    .from(agentPluginCredentials)
    .where(and(eq(agentPluginCredentials.agentId, agentId), eq(agentPluginCredentials.provider, provider)))
    .limit(1);

  if (!row?.refreshTokenEnc) return null;

  const refreshPlain = decryptToken(row.refreshTokenEnc);
  if (!refreshPlain) return null;

  if (dedicated) {
    let scopes: unknown;
    try { scopes = JSON.parse(row.scopesJson ?? "[]"); } catch { return null; }
    if (!Array.isArray(scopes) || scopes.length !== dedicated.scopes.length || !dedicated.scopes.every(scope => scopes.includes(scope))) return null;
  }
  const clientId = dedicated?.clientId ?? getGoogleAgentClientId();
  const clientSecret = dedicated?.clientSecret ?? getGoogleAgentClientSecret();
  if (!clientId || !clientSecret) return null;

  const now = Date.now();
  const skewMs = 90_000;
  const expiresMs = row.expiresAt ? new Date(row.expiresAt).getTime() : 0;

  if (row.accessTokenEnc && expiresMs > now + skewMs) {
    const access = decryptToken(row.accessTokenEnc);
    if (access) return !dedicated || await matchesMailbox(access, dedicated.mailbox) ? access : null;
  }

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshPlain,
    grant_type: "refresh_token",
  });

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });

  const json = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
  };

  if (!res.ok || !json.access_token) {
    const code = sanitizeTokenRefreshErrorForStorage(json.error, res.status);
    await db
      .update(agentPluginCredentials)
      .set({
        lastError: code,
        updatedAt: new Date(),
      })
      .where(and(
        eq(agentPluginCredentials.id, row.id),
        eq(agentPluginCredentials.agentId, agentId),
        eq(agentPluginCredentials.provider, provider)
      ));
    return null;
  }

  if (dedicated) {
    if (json.scope !== undefined) {
      const scopes = json.scope.split(/\s+/).filter(Boolean);
      if (scopes.length !== dedicated.scopes.length || !dedicated.scopes.every(scope => scopes.includes(scope))) return null;
    }
    if (!await matchesMailbox(json.access_token, dedicated.mailbox)) return null;
  }
  const accessEnc = encryptToken(json.access_token);
  const expSec = typeof json.expires_in === "number" ? json.expires_in : 3600;
  const newExpires = new Date(now + expSec * 1000);

  await db
    .update(agentPluginCredentials)
    .set({
      accessTokenEnc: accessEnc,
      expiresAt: newExpires,
      lastError: null,
      updatedAt: new Date(),
    })
    .where(and(
        eq(agentPluginCredentials.id, row.id),
        eq(agentPluginCredentials.agentId, agentId),
        eq(agentPluginCredentials.provider, provider)
      ));

  return json.access_token;
}
