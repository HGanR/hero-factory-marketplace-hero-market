import type { Metadata } from "next";
import { HubLanding } from "@/components/financial-readiness/HubLanding";

export default function FinancialReadinessPage() {
  return <HubLanding />;
}

export const metadata: Metadata = {
  title: "Business Financial Readiness & Organizational Planning",
  description: "Explore tools for assessing business financial readiness and organizing your business infrastructure.",
  alternates: { canonical: "/financial-readiness" },
  openGraph: { title: "Business Financial Readiness & Organizational Planning", description: "Explore tools for assessing business financial readiness and organizing your business infrastructure.", url: "/financial-readiness" },
  twitter: { card: "summary_large_image", title: "Business Financial Readiness & Organizational Planning", description: "Explore tools for assessing business financial readiness and organizing your business infrastructure." },
};
