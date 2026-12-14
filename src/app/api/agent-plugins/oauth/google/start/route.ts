import { getSkipperOAuthSessionBinding } from "@/lib/agent-plugins/skipper-oauth-session";
import { NextRequest, NextResponse } from "next/server";
import { requireUserId } from "@/lib/auth";
import { randomBytes, createHash } from "node:crypto";
import { getExecutiveAdminUserId } from "@/lib/admin/get-executive-admin-user-id";
import { canAccessAgent } from "@/lib/agents/agent-access";
import { createAgentPluginOAuthState } from "@/lib/agent-plugins/oauth-state";
import { GOOGLE_AGENT_SCOPES } from "@/lib/agent-plugins/registry";
import { getGoogleAgentClientId, getGoogleAgentRedirectUri, isGoogleAgentOAuthConfigured } from "@/lib/agent-plugins/google-config";
import { getSkipperGoogleConfig } from "@/lib/executive-agent/skipper-google-config";
import { sanitizeOAuthReturnPath } from "@/lib/social/oauth-return-to";

export async function GET(req: NextRequest) {
  try {
    const userId = requireUserId(req);

    const { searchParams } = new URL(req.url);
    const agentId = searchParams.get("agentId")?.trim() ?? "";
    if (!agentId) {
      return NextResponse.json({ error: "agentId is required" }, { status: 400 });
    }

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

    const returnTo = sanitizeOAuthReturnPath(searchParams.get("returnTo")?.trim() || "/app/agents");

    const isSkipper =
      agentId === process.env.SKIPPER_OUTREACH_AGENT_ID?.trim();

    const verifier = isSkipper
      ? randomBytes(32).toString("base64url")
      : undefined;

    const skipperChallenge = verifier
      ? createHash("sha256").update(verifier).digest("base64url")
      : undefined;

    const skipperSessionBinding = skipperChallenge
      ? getSkipperOAuthSessionBinding(req, skipperChallenge)
      : undefined;

    if (isSkipper && !skipperSessionBinding) {
      return NextResponse.json(
        { error: "OAuth session binding unavailable" },
        { status: 403 }
      );
    }

    const state = createAgentPluginOAuthState({
      userId: String(userId),
      agentId,
      returnTo,
      skipperChallenge,
      skipperSessionBinding: skipperSessionBinding ?? undefined,
    });

    const dedicated = isSkipper ? getSkipperGoogleConfig() : null;
    if (!dedicated && !isGoogleAgentOAuthConfigured()) {
      return NextResponse.json({ error: "Google agent OAuth is not configured." }, { status: 503 });
    }
    const clientId = dedicated?.clientId ?? getGoogleAgentClientId()!;
    const redirectUri = dedicated?.redirectUri ?? getGoogleAgentRedirectUri();

    const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    auth.searchParams.set("client_id", clientId);
    auth.searchParams.set("redirect_uri", redirectUri);
    auth.searchParams.set("response_type", "code");
    auth.searchParams.set("scope", (dedicated?.scopes ?? GOOGLE_AGENT_SCOPES).join(" "));
    auth.searchParams.set("access_type", "offline");
    auth.searchParams.set("prompt", "consent");
    auth.searchParams.set("state", state);
    if (dedicated) auth.searchParams.set("login_hint", dedicated.mailbox);

    if (verifier && skipperChallenge) {
      auth.searchParams.set("code_challenge", skipperChallenge);
      auth.searchParams.set("code_challenge_method", "S256");
    }

    const response = NextResponse.redirect(auth.toString());

    if (verifier) {
      response.cookies.set("__Host-skipper-oauth", verifier, {
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        path: "/",
        maxAge: 600,
      });
    }

    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Unauthorized";
    if (msg === "Unauthorized") return NextResponse.json({ error: msg }, { status: 401 });
    console.error("[agent-plugins/google/start]", e);
    return NextResponse.json({ error: "OAuth start failed" }, { status: 500 });
  }
}
