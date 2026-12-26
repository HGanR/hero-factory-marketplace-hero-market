import "server-only";

import { NextRequest, NextResponse } from "next/server";

import {
  getExecutiveAdminUserId,
} from "@/lib/admin/get-executive-admin-user-id";

import {
  readExecutiveWorkforceIntelligence,
} from "@/lib/executive-agent/workforce/workforce-intelligence-reader";

import {
  handleWorkforceRequest,
} from "@/lib/executive-agent/workforce/workforce-handler";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const result = await handleWorkforceRequest({
    authorize: () => getExecutiveAdminUserId(request),
    readRegistry: readExecutiveWorkforceIntelligence,
  });

  if (result.status === 503) console.warn("[skipper-workforce] authorization or owner registry service unavailable");

  return NextResponse.json(result.body, {
    status: result.status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      "Vary": "Cookie",
    },
  });
}
