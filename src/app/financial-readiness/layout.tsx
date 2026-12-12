import { requireProductPage } from "@/lib/product-entitlements/page-access";
export const dynamic = "force-dynamic";
import type { Metadata } from "next";
import { FinancialReadinessLayoutClient } from "@/components/financial-readiness/FinancialReadinessLayoutClient";

export const metadata: Metadata = {
  title: "Financial Readiness Center",
  description:
    "Credit foundation, credit optimization, and debt resolution — modular workflows with AI-assisted guidance.",
};

export default async function FinancialReadinessLayout({ children }: { children: React.ReactNode }) {
  await requireProductPage("dashboard-tools");
  return <FinancialReadinessLayoutClient>{children}</FinancialReadinessLayoutClient>;
}
