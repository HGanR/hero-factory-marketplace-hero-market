import { assertSkipperOAuthEncryption, encryptSkipperOAuthToken, decryptSkipperOAuthToken } from "./skipper-oauth-encryption";
import { eq, and, sql, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import {
  withSkipperCorrespondenceDb,
} from "@/lib/executive-agent/skipper-correspondence-db";
import { agentPluginCredentials } from "@/lib/db/schema";
import { encryptToken, decryptToken } from "@/lib/social/encrypt";
import { getGoogleAgentClientId, getGoogleAgentClientSecret } from "@/lib/agent-plugins/google-config";
import { sanitizeTokenRefreshErrorForStorage } from "@/lib/agent-plugins/google-api-errors";

import { getSkipperGoogleConfig } from "@/lib/executive-agent/skipper-google-config";
import { readSkipperBoundedJson } from "@/lib/executive-agent/skipper-bounded-json";

const SKIPPER_OAUTH_REQUEST_TIMEOUT_MS = 10_000;
const SKIPPER_OAUTH_TOTAL_TIMEOUT_MS = 45_000;
const SKIPPER_OAUTH_RESPONSE_LIMIT_BYTES = 65_536;

function skipperRequestSignal(
  parent?: AbortSignal
): AbortSignal {
  parent?.throwIfAborted();

  const timeout = AbortSignal.timeout(
    SKIPPER_OAUTH_REQUEST_TIMEOUT_MS
  );

  return parent
    ? AbortSignal.any([parent, timeout])
    : timeout;
}

async function matchesMailbox(
  token: string,
  mailbox: string,
  signal?: AbortSignal
): Promise<boolean> {
  try {
    const profileSignal = skipperRequestSignal(signal);

    const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      redirect: "error",
      signal: profileSignal,
    });
    const profile = await readSkipperBoundedJson(
      res,
      SKIPPER_OAUTH_RESPONSE_LIMIT_BYTES,
      profileSignal
    ) as { emailAddress?: string };

    profileSignal.throwIfAborted();
    signal?.throwIfAborted();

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

export async function getValidSkipperGoogleAccessToken(
  signal?: AbortSignal
): Promise<string | null> {
  signal?.throwIfAborted();

  assertSkipperOAuthEncryption();
  const config = getSkipperGoogleConfig();

  const deadline = AbortSignal.timeout(
    SKIPPER_OAUTH_TOTAL_TIMEOUT_MS
  );

  const operationSignal = signal
    ? AbortSignal.any([signal, deadline])
    : deadline;

  return resolveGoogleAccessToken(
    config.agentId,
    config,
    operationSignal
  );
}

async function resolveGoogleAccessToken(
  agentId: string,
  dedicated: ReturnType<typeof getSkipperGoogleConfig> | null,
  signal?: AbortSignal,
): Promise<string | null> {
  signal?.throwIfAborted();
  const provider = dedicated
    ? PROVIDER_SKIPPER_GOOGLE
    : PROVIDER_GOOGLE;

  // Shared Google agents retain their existing DB behavior.
  const sharedDb = dedicated ? null : await getDb();

  const runCredentialQuery = async <T>(
    run: (
      db: NonNullable<typeof sharedDb>
    ) => Promise<T>
  ): Promise<T> => {
    signal?.throwIfAborted();

    if (dedicated) {
      if (!signal) {
        throw new Error("SKIPPER OAuth deadline unavailable.");
      }

      return withSkipperCorrespondenceDb(
        signal,
        async db => {
          signal.throwIfAborted();
          const result = await run(
            db as unknown as NonNullable<typeof sharedDb>
          );
          signal.throwIfAborted();
          return result;
        }
      );
    }

    if (!sharedDb) {
      throw new Error("Google credential database unavailable.");
    }

    return run(sharedDb);
  };

  const [row] = await runCredentialQuery(async db =>
    db
      .select()
      .from(agentPluginCredentials)
      .where(and(
        eq(agentPluginCredentials.agentId, agentId),
        eq(agentPluginCredentials.provider, provider)
      ))
      .limit(1)
  );

  signal?.throwIfAborted();

  if (!row?.refreshTokenEnc) return null;

  const credentialIdentity = and(
    eq(agentPluginCredentials.id, row.id),
    eq(agentPluginCredentials.agentId, agentId),
    eq(agentPluginCredentials.provider, provider)
  );

  // Compare the original dedicated credential state
  // atomically, including nullable and case-sensitive fields.
  const credentialSnapshot = dedicated
    ? and(
        credentialIdentity,
        sql`BINARY ${agentPluginCredentials.refreshTokenEnc}
          <=> BINARY ${row.refreshTokenEnc}`,
        sql`BINARY ${agentPluginCredentials.accessTokenEnc}
          <=> BINARY ${row.accessTokenEnc}`,
        sql`BINARY ${agentPluginCredentials.scopesJson}
          <=> BINARY ${row.scopesJson}`,
        sql`BINARY ${agentPluginCredentials.lastError}
          <=> BINARY ${row.lastError}`,
        row.expiresAt === null
          ? isNull(agentPluginCredentials.expiresAt)
          : eq(agentPluginCredentials.expiresAt, row.expiresAt),
        eq(agentPluginCredentials.updatedAt, row.updatedAt)
      )
    : credentialIdentity;

  const refreshPlain = (dedicated ? decryptSkipperOAuthToken(row.refreshTokenEnc, agentId, "refresh") : decryptToken(row.refreshTokenEnc));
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
    const access = (dedicated ? decryptSkipperOAuthToken(row.accessTokenEnc, agentId, "access") : decryptToken(row.accessTokenEnc));
    if (access) {
      if (!dedicated) return access;

      if (!await matchesMailbox(
        access,
        dedicated.mailbox,
        signal
      )) return null;

      const current = await runCredentialQuery(async db =>
        db.select({ id: agentPluginCredentials.id })
          .from(agentPluginCredentials)
          .where(credentialSnapshot)
          .limit(1)
      );

      signal?.throwIfAborted();

      return current.length === 1 ? access : null;
    }
  }

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshPlain,
    grant_type: "refresh_token",
  });

  signal?.throwIfAborted();

  const refreshSignal = dedicated
    ? skipperRequestSignal(signal)
    : undefined;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    ...(dedicated ? {
      cache: "no-store" as const,
      redirect: "error" as const,
      signal: refreshSignal,
    } : {}),
  });

  const json = (await (
    dedicated
      ? readSkipperBoundedJson(
          res,
          SKIPPER_OAUTH_RESPONSE_LIMIT_BYTES,
          refreshSignal,
          { allowHttpError: true }
        )
      : res.json()
  ).catch((error) => {
    refreshSignal?.throwIfAborted();

    if (dedicated) {
      throw error;
    }

    return {};
  })) as {
    access_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
  };

  refreshSignal?.throwIfAborted();
  signal?.throwIfAborted();

  if (dedicated && (
    !json ||
    typeof json !== "object" ||
    Array.isArray(json)
  )) {
    throw new Error("Invalid OAuth response.");
  }

  if (!res.ok || !json.access_token) {
    const code = sanitizeTokenRefreshErrorForStorage(
      dedicated
        ? (typeof json.error === "string"
            ? json.error
            : undefined)
        : json.error,
      res.status
    );
    await runCredentialQuery(async db => {
      signal?.throwIfAborted();
      await db
        .update(agentPluginCredentials)
        .set({
          lastError: code,
          updatedAt: new Date(),
        })
        .where(credentialSnapshot);
      signal?.throwIfAborted();
    });
    return null;
  }

  if (dedicated) {
    if (json.scope !== undefined) {
      const scopes = json.scope.split(/\s+/).filter(Boolean);
      if (scopes.length !== dedicated.scopes.length || !dedicated.scopes.every(scope => scopes.includes(scope))) return null;
    }
    if (!await matchesMailbox(
      json.access_token,
      dedicated.mailbox,
      signal
    )) return null;
  }
  signal?.throwIfAborted();

  const accessEnc = (dedicated ? encryptSkipperOAuthToken(json.access_token, agentId, "access") : encryptToken(json.access_token));
  const expSec = typeof json.expires_in === "number" ? json.expires_in : 3600;
  const newExpires = new Date(now + expSec * 1000);

  const updateAccepted = await runCredentialQuery(async db => {
    signal?.throwIfAborted();
    const result = await db
      .update(agentPluginCredentials)
      .set({
        accessTokenEnc: accessEnc,
        expiresAt: newExpires,
        lastError: null,
        updatedAt: new Date(),
      })
      .where(credentialSnapshot);

    signal?.throwIfAborted();

    if (!dedicated) return true;

    const outcome = result[0] as unknown as {
      affectedRows?: number;
    };

    return outcome?.affectedRows === 1;
  });

  signal?.throwIfAborted();

  // A stale or deleted credential record must never
  // authorize return of the newly refreshed token.
  if (!updateAccepted) return null;

  return json.access_token;
}
