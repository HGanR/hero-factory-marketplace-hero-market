import { consumeSkipperOAuthState } from "@/lib/agent-plugins/skipper-oauth-replay";
import { getSkipperOAuthSessionBinding } from "@/lib/agent-plugins/skipper-oauth-session";
import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { and, eq } from "drizzle-orm";
import { requireUserId } from "@/lib/auth";
import { getExecutiveAdminUserId } from "@/lib/admin/get-executive-admin-user-id";
import { canAccessAgent } from "@/lib/agents/agent-access";
import { verifyAgentPluginOAuthState } from "@/lib/agent-plugins/oauth-state";
import { getGoogleAgentClientId, getGoogleAgentClientSecret, getGoogleAgentRedirectUri } from "@/lib/agent-plugins/google-config";
import { getSkipperGoogleConfig } from "@/lib/executive-agent/skipper-google-config";
import { encryptToken } from "@/lib/social/encrypt";
import { assertSkipperOAuthEncryption, encryptSkipperOAuthToken } from "@/lib/agent-plugins/skipper-oauth-encryption";
import { getDb } from "@/lib/db";
import { ensureAgentTables } from "@/lib/db/agents-ensure";
import { agentPluginCredentials } from "@/lib/db/schema";
import { sanitizeOAuthReturnPath } from "@/lib/social/oauth-return-to";

const PROVIDER_GOOGLE = "google";
const PROVIDER_SKIPPER_GOOGLE = "skipper_google";

export async function GET(req: NextRequest) {
  try {
    const userId = requireUserId(req);
    const { searchParams } = new URL(req.url);
    const err = searchParams.get("error");
    if (err) {
      return NextResponse.redirect(
        new URL(`/app/agents?google_error=${encodeURIComponent(err)}`, req.url).toString()
      );
    }

    const code = searchParams.get("code");
    const stateRaw = searchParams.get("state");
    if (!code || !stateRaw) {
      return NextResponse.json({ error: "Missing code or state" }, { status: 400 });
    }

    const state = verifyAgentPluginOAuthState(stateRaw);
    if (!state || state.userId !== String(userId)) {
      return NextResponse.json({ error: "Invalid state" }, { status: 400 });
    }

    const agentId = state.agentId;
    // Dedicated SKIPPER OAuth requires executive authority.
    if (agentId === process.env.SKIPPER_OUTREACH_AGENT_ID?.trim()) {
      const executiveAdminId = await getExecutiveAdminUserId(req);

      if (
        executiveAdminId == null ||
        String(executiveAdminId) !== String(userId)
      ) {
        return NextResponse.json(
          { error: "Executive administrator authorization required" },
          { status: 403 }
        );
      }
    }

    const ok = await canAccessAgent(agentId, userId);
    if (!ok) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const dedicated = agentId === process.env.SKIPPER_OUTREACH_AGENT_ID?.trim() ? getSkipperGoogleConfig() : null;
    if (dedicated) assertSkipperOAuthEncryption();
    let verifier: string | undefined;

    if (Boolean(dedicated) !== Boolean(state.skipperChallenge)) {
      return NextResponse.json(
        { error: "OAuth mode mismatch" },
        { status: 400 }
      );
    }

    if (dedicated) {
      verifier = req.cookies.get("__Host-skipper-oauth")?.value;

      if (!verifier || !/^[A-Za-z0-9_-]{43}$/.test(verifier)) {
        return NextResponse.json(
          { error: "Missing OAuth browser verification" },
          { status: 400 }
        );
      }

      const challenge = crypto.createHash("sha256")
        .update(verifier).digest("base64url");

      if (challenge !== state.skipperChallenge) {
        return NextResponse.json(
          { error: "Invalid OAuth browser verification" },
          { status: 400 }
        );
      }
    }

    if (dedicated) {
      const binding = state.skipperChallenge
        ? getSkipperOAuthSessionBinding(req, state.skipperChallenge)
        : null;

      if (!binding || !state.skipperSessionBinding ||
          binding !== state.skipperSessionBinding) {
        return NextResponse.json(
          { error: "OAuth session verification failed" },
          { status: 403 }
        );
      }
    }

    const provider = dedicated
      ? PROVIDER_SKIPPER_GOOGLE
      : PROVIDER_GOOGLE;

    const clientId = dedicated?.clientId ?? getGoogleAgentClientId();
    const clientSecret = dedicated?.clientSecret ?? getGoogleAgentClientSecret();
    if (!clientId || !clientSecret) {
      return NextResponse.json({ error: "OAuth not configured" }, { status: 503 });
    }

    const body = new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: dedicated?.redirectUri ?? getGoogleAgentRedirectUri(),
      grant_type: "authorization_code",
    });

    if (dedicated) {
      const consumed = await consumeSkipperOAuthState(stateRaw);

      if (!consumed) {
        return NextResponse.json(
          {
            error: "OAuth state already consumed or verification unavailable. Restart authorization."
          },
          { status: 409 }
        );
      }
    }

    if (verifier) body.set("code_verifier", verifier);

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });

    const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
      error?: string;
    };

    if (!tokenRes.ok || !tokenJson.access_token) {
      console.error("[google/callback] token exchange failed", tokenRes.status);
      return NextResponse.redirect(
        new URL(
          `/app/agents?google_error=${encodeURIComponent(tokenJson.error ?? "token_exchange")}`,
          req.url
        ).toString()
      );
    }

    const refresh = tokenJson.refresh_token ?? "";
    const scopes = (tokenJson.scope ?? "")
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (dedicated) {
      if (!refresh || scopes.length !== dedicated.scopes.length || !dedicated.scopes.every(scope => scopes.includes(scope))) {
        return NextResponse.json({ error: "SKIPPER requires dedicated Gmail scopes and a fresh refresh token" }, { status: 403 });
      }
      const profileRes = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
        cache: "no-store",
      });
      const profile = await profileRes.json().catch(() => ({})) as { emailAddress?: string };
      if (!profileRes.ok || profile.emailAddress?.trim().toLowerCase() !== dedicated.mailbox.trim().toLowerCase()) {
        return NextResponse.json({ error: "Unauthorized SKIPPER mailbox" }, { status: 403 });
      }
    }

    const expiresIn = typeof tokenJson.expires_in === "number" ? tokenJson.expires_in : 3600;
    const expiresAt = new Date(Date.now() + expiresIn * 1000);

    const db = await getDb();
    await ensureAgentTables();
    const [existing] = await db
      .select()
      .from(agentPluginCredentials)
      .where(
        and(eq(agentPluginCredentials.agentId, agentId), eq(agentPluginCredentials.provider, provider))
      )
      .limit(1);

    const accessEnc = dedicated ? encryptSkipperOAuthToken(tokenJson.access_token, agentId, "access") : encryptToken(tokenJson.access_token);
    const refreshEnc = refresh
      ? (dedicated ? encryptSkipperOAuthToken(refresh, agentId, "refresh") : encryptToken(refresh))
      : existing?.refreshTokenEnc ?? null;

    const rowId = existing?.id ?? crypto.randomUUID();

    await db
      .insert(agentPluginCredentials)
      .values({
        id: rowId,
        agentId,
        provider,
        refreshTokenEnc: refreshEnc,
        accessTokenEnc: accessEnc,
        expiresAt,
        scopesJson: JSON.stringify(scopes),
        lastError: null,
      })
      .onDuplicateKeyUpdate({
        set: {
          refreshTokenEnc: refreshEnc ?? undefined,
          accessTokenEnc: accessEnc,
          expiresAt,
          scopesJson: JSON.stringify(scopes),
          lastError: null,
          updatedAt: new Date(),
        },
      });

    const returnTo = sanitizeOAuthReturnPath(state.returnTo, "/app/agents");
    const sep = returnTo.includes("?") ? "&" : "?";
    const url = `${returnTo}${sep}google_connected=1&agent=${encodeURIComponent(agentId)}`;
    const response = NextResponse.redirect(
      new URL(url, req.url).toString()
    );

    if (dedicated) {
      response.cookies.set("__Host-skipper-oauth", "", {
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        path: "/",
        maxAge: 0,
      });
    }

    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Unauthorized";
    if (msg === "Unauthorized") return NextResponse.json({ error: msg }, { status: 401 });
    console.error("[agent-plugins/google/callback]", e);
    return NextResponse.json({ error: "Callback failed" }, { status: 500 });
  }
}
