import { NextRequest, NextResponse } from "next/server";
import { requireSkipperCorrespondenceAdmin } from "@/lib/admin/require-skipper-correspondence-admin";
import { generateSkipperMockCommercialReply } from "@/lib/executive-agent/skipper-commercial-reply-draft";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;
const headers = { "Cache-Control": "private, no-store" };

export async function POST(req: NextRequest) {
  const respond = (body: object, status = 200) => NextResponse.json(body, { status, headers });
  try {
    if (process.env.SKIPPER_COMMERCIAL_MOCK_ENABLED !== "true") return respond({ error: "Mock disabled" }, 404);
    if (req.headers.get("origin") !== req.nextUrl.origin) return respond({ error: "Forbidden" }, 403);
    if (!(await requireSkipperCorrespondenceAdmin(req))) return respond({ error: "Unauthorized" }, 401);
    if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return respond({ error: "Expected JSON" }, 415);
    const reader = req.body?.getReader();
    if (!reader) return respond({ error: "Missing body" }, 400);
    const decoder = new TextDecoder();
    let raw = "";
    let bytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 1024) { await reader.cancel(); return respond({ error: "Body too large" }, 413); }
        raw += decoder.decode(value, { stream: true });
      }
      raw += decoder.decode();
    } finally { reader.releaseLock(); }
    let body: unknown;
    try { body = JSON.parse(raw); } catch { return respond({ error: "Invalid JSON" }, 400); }
    if (!body || typeof body !== "object" || Object.keys(body).length !== 1 || !("scenario" in body)) return respond({ error: "Invalid scenario" }, 400);
    const scenario = body.scenario;
    if (scenario !== "novice_trust" && scenario !== "experienced_trust" && scenario !== "membership") return respond({ error: "Invalid scenario" }, 400);
    const draft = await generateSkipperMockCommercialReply(scenario);
    return respond({ scenario, draft, mode: "synthetic_draft_only" });
  } catch {
    return respond({ error: "Mock generation unavailable" }, 503);
  }
}
