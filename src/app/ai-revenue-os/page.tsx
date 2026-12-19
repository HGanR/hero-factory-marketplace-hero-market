import type { Metadata } from "next";
import { AIRevenueOsPageGate } from "./AiRevenueOsPageGate";

export default function AIRevenueOSPage() {
  return <AIRevenueOsPageGate />;
}

export const metadata: Metadata = {
  title: "AI Revenue OS™ — AI Business Automation & Revenue Workflows",
  description: "Explore AI-assisted business growth, customer engagement and revenue workflows with AI Revenue OS.",
  alternates: { canonical: "/ai-revenue-os" },
  openGraph: { title: "AI Revenue OS™ — AI Business Automation & Revenue Workflows", description: "Explore AI-assisted business growth, customer engagement and revenue workflows with AI Revenue OS.", url: "/ai-revenue-os" },
  twitter: { card: "summary_large_image", title: "AI Revenue OS™ — AI Business Automation & Revenue Workflows", description: "Explore AI-assisted business growth, customer engagement and revenue workflows with AI Revenue OS." },
};
