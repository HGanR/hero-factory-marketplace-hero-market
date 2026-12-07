import { NextResponse } from "next/server";
import { getAuthedUserId } from "@/lib/api/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const headers = { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" };
  const userId = await getAuthedUserId();
  if (userId === null) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers });
  }
  return NextResponse.json({ owner: String(userId) }, { headers });
}
