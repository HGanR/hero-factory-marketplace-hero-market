import "server-only";
import { createHmac } from "node:crypto";
import type { NextRequest } from "next/server";

export function getSkipperOAuthSessionBinding(
  req: NextRequest,
  challenge: string
): string | null {
  const admin = req.cookies.get("admin-token")?.value ?? "";
  const auth = req.cookies.get("auth-token")?.value ?? "";

  if (!admin && !auth) return null;

  const secret =
    process.env.AGENT_PLUGIN_OAUTH_STATE_SECRET?.trim() ||
    process.env.JWT_SECRET?.trim();

  if (!secret) return null;

  return createHmac("sha256", secret)
    .update(JSON.stringify([
      "skipper-oauth-session-v1",
      challenge,
      admin,
      auth,
    ]))
    .digest("base64url");
}
