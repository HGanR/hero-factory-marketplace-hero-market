import type { ReactNode } from "react";
import { requireProductPage } from "@/lib/product-entitlements/page-access";
import TrustRecordsLayoutClient from "./TrustRecordsLayoutClient";

export const dynamic = "force-dynamic";

export default async function TrustRecordsLayout({ children }: { children: ReactNode }) {
  await requireProductPage("dashboard-tools");
  return <TrustRecordsLayoutClient>{children}</TrustRecordsLayoutClient>;
}
