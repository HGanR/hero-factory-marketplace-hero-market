import { NextRequest, NextResponse } from "next/server";
import { getExecutiveAdminUserId } from "@/lib/admin/get-executive-admin-user-id";
import { readRegistrationAudienceCounts } from "@/lib/executive-agent/skipper-registration-audience";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const adminUserId = await getExecutiveAdminUserId(req);
  if (adminUserId == null) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const counts = await readRegistrationAudienceCounts(req.signal);
    return NextResponse.json(counts, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Registration counts unavailable" }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  }
}
