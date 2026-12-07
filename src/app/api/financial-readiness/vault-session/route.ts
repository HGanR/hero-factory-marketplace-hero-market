import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { marketplaceUserIdFromSessionCookiePair } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const headers = { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" };
  // Never substitute an administrator cookie for the member identity.
  const cookieStore = await cookies();
  const userId = marketplaceUserIdFromSessionCookiePair(cookieStore.get("auth-token")?.value ?? "", "");
  if (userId === null || !Number.isSafeInteger(userId) || userId <= 0) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers });
  }
  return NextResponse.json({ owner: String(userId) }, { headers });
}
