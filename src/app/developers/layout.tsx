import type { ReactNode } from "react";
import { requireProductPage } from "@/lib/product-entitlements/page-access";

export const dynamic = "force-dynamic";

export default async function ProtectedLayout({ children }: { children: ReactNode }) {
  await requireProductPage("dashboard-advanced");
  return children;
}
