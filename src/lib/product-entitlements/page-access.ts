import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { resolveNpcAdminSessionFromCookieHeader } from "@/lib/admin/require-npc-admin";
import { memberProductAccess } from "./server";
import type { ProductKey } from "./catalog";

export async function requireProductPage(key: ProductKey): Promise<void> {
  const jar = await cookies();
  if (await resolveNpcAdminSessionFromCookieHeader(jar.toString())) return;
  if (!await memberProductAccess(jar.get("auth-token")?.value, key)) {
    redirect("/access-denied");
  }
}
