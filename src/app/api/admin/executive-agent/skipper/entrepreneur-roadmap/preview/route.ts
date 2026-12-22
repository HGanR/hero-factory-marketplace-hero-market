import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { getExecutiveAdminUserId } from "@/lib/admin/get-executive-admin-user-id";
import { readSkipperRequestJson, SkipperRequestBodyError } from "@/lib/marketplace/skipper-request-body";
import { createEntrepreneurRoadmapDraft } from "@/lib/executive-agent/skipper-entrepreneur-roadmap";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}

// An admin-only synthetic scenario preview; not connected to the mail queue.
export async function POST(req: NextRequest) {
  try {
    if (req.headers.get("origin") !== req.nextUrl.origin) return reply({ code: "ORIGIN_REJECTED" }, 403);
    if (await getExecutiveAdminUserId(req) == null) return reply({ code: "UNAUTHORIZED" }, 401);
    if (process.env.SKIPPER_ENTREPRENEUR_ROADMAP_PREVIEW_ENABLED !== "true") return reply({ code: "PREVIEW_DISABLED" }, 503);
    if ((req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase() !== "application/json") {
      return reply({ code: "UNSUPPORTED_CONTENT_TYPE" }, 415);
    }
    const body = await readSkipperRequestJson(req, 24576);
    req.signal.throwIfAborted();
    return reply({ draftOnly: true, roadmap: createEntrepreneurRoadmapDraft(body) });
  } catch (error) {
    if (error instanceof SkipperRequestBodyError) return reply({ code: error.code }, error.httpStatus);
    return reply({ code: "PREVIEW_UNAVAILABLE" }, 503);
  }
}
