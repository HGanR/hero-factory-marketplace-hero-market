import "server-only";

import { NextRequest, NextResponse } from "next/server";

import {
  getExecutiveAdminUserId,
} from "@/lib/admin/get-executive-admin-user-id";

import {
  handleWorkforcePortrait,
} from "@/lib/executive-agent/workforce/workforce-portrait";

import {
  readExecutiveAgentPortrait,
} from "@/lib/executive-agent/workforce/workforce-portrait-reader";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const result = await handleWorkforcePortrait(
    request.nextUrl.searchParams.get("agentId"),
    {
      authorize: () => getExecutiveAdminUserId(request),
      readPortrait: readExecutiveAgentPortrait,
    }
  );

  const headers = {
    "Cache-Control": "private, no-store, max-age=0",
    "Vary": "Cookie",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  };

  if (!result.portrait) {
    return new NextResponse(null, {
      status: result.status,
      headers,
    });
  }

  return new NextResponse(
    Uint8Array.from(result.portrait.bytes),
    {
      status: 200,
      headers: {
        ...headers,
        "Content-Type": result.portrait.mimeType,
        "Content-Length": String(
          result.portrait.bytes.length
        ),
      },
    }
  );
}
