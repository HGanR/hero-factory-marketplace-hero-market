import { NextRequest, NextResponse } from "next/server";
import {
  requireSkipperCorrespondenceAdmin,
} from "@/lib/admin/require-skipper-correspondence-admin";
import {
  syncSkipperCorrespondencePage,
} from "@/lib/executive-agent/skipper-correspondence-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = {
  "Cache-Control": "private, no-store",
};

export async function POST(req: NextRequest) {
  try {
    req.signal.throwIfAborted();

    const adminId = await requireSkipperCorrespondenceAdmin(req);

    if (!adminId) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers }
      );
    }

    req.signal.throwIfAborted();

    const origin = req.headers.get("origin");

    if (!origin || origin !== req.nextUrl.origin) {
      return NextResponse.json(
        { error: "Invalid request origin." },
        { status: 403, headers }
      );
    }

    if (
      process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED
        !== "true"
    ) {
      return NextResponse.json(
        { error: "SKIPPER mailbox synchronization is disabled." },
        { status: 503, headers }
      );
    }

    if (
      !req.headers.get("content-type")
        ?.toLowerCase().startsWith("application/json")
    ) {
      return NextResponse.json(
        { error: "Invalid content type." },
        { status: 415, headers }
      );
    }

    req.signal.throwIfAborted();

    const raw = await req.text();

    req.signal.throwIfAborted();

    if (Buffer.byteLength(raw, "utf8") > 4096) {
      return NextResponse.json(
        { error: "Request too large." },
        { status: 413, headers }
      );
    }

    let body: { pageToken?: unknown };

    try {
      body = JSON.parse(raw);
    } catch {
      return NextResponse.json(
        { error: "Invalid request." },
        { status: 400, headers }
      );
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { error: "Invalid request." },
        { status: 400, headers }
      );
    }

    const pageToken = body.pageToken;

    if (
      pageToken != null &&
      (
        typeof pageToken !== "string" ||
        pageToken.length > 2048 ||
        /[\x00-\x1f\x7f]/.test(pageToken)
      )
    ) {
      return NextResponse.json(
        { error: "Invalid page token." },
        { status: 400, headers }
      );
    }

    const result = await syncSkipperCorrespondencePage(
      typeof pageToken === "string"
        ? pageToken
        : undefined,
      req.signal
    );

    req.signal.throwIfAborted();

    return NextResponse.json(result, { headers });

  } catch {
    return NextResponse.json(
      { error: "SKIPPER mailbox synchronization unavailable." },
      { status: 503, headers }
    );
  }
}
