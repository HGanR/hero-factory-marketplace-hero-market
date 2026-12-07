import { NextResponse } from "next/server";
import { getAuthedUserId } from "@/lib/api/auth";

export const runtime = "nodejs";

// Containment: do not create public archives containing confidential financial records.
export async function POST() {
  if (!(await getAuthedUserId())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ error: "Tax handoff exports are temporarily disabled pending secure storage." }, { status: 503, headers: { "Cache-Control": "no-store" } });
}
