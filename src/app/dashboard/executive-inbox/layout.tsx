import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { resolveNpcAdminSessionFromCookieHeader } from "@/lib/admin/require-npc-admin";
import { memberProductAccess } from "@/lib/product-entitlements/server";

export const dynamic = "force-dynamic";

export default async function ExecutiveInboxLayout({ children }: { children: ReactNode }) {
  const jar = await cookies();
  const admin = await resolveNpcAdminSessionFromCookieHeader(jar.toString());
  if (!admin && !await memberProductAccess(jar.get("auth-token")?.value, "dashboard-inbox")) {
    redirect("/access-denied");
  }
  return children;
}
