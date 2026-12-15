import { NextRequest, NextResponse } from "next/server";
import { requireSkipperCorrespondenceAdmin } from "@/lib/admin/require-skipper-correspondence-admin";
import { inspectSkipperRegistrationOutreachBatch } from "@/lib/executive-agent/skipper-registration-outreach-worker";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: NextRequest) {
  const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
  try {
    if (request.headers.get("origin") !== request.nextUrl.origin) return reply({ error: "Forbidden" }, 403);
    if (!(await requireSkipperCorrespondenceAdmin(request))) return reply({ error: "Unauthorized" }, 401);
    if (process.env.SKIPPER_COMMERCIAL_MOCK_ENABLED !== "true") return reply({ error: "Diagnostics disabled" }, 404);
    const result = await inspectSkipperRegistrationOutreachBatch();
    return reply({ ...result, queueEnabled: process.env.SKIPPER_REGISTRATION_OUTREACH_QUEUE_ENABLED === "true", automaticEnabled: process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED === "true" });
  } catch {
    return reply({ error: "Outreach diagnostics unavailable" }, 503);
  }
}
