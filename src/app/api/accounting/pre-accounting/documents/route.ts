import { NextResponse } from "next/server";
import { getAuthedUserId } from "@/lib/api/auth";

export const runtime = "nodejs";

// Containment: never parse or persist financial uploads until private storage is implemented.
export async function POST() {
  if (!(await getAuthedUserId())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ error: "Financial document uploads are temporarily disabled pending secure storage." }, { status: 503, headers: { "Cache-Control": "no-store" } });
}
