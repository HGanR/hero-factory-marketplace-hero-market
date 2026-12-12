import { requireProductPage } from "@/lib/product-entitlements/page-access";
export const dynamic = "force-dynamic";
import type { Metadata } from "next";
import type { ReactNode } from "react";

const title = "AI Agent Studio | TroothHurtz";
const description = "Create, customize and deploy your AI agents with TroothHurtz AI Agency Studio.";
const url = "https://troothhurtz.app/app/agents";
const image = "https://troothhurtz.app/ai-agency-social.png";

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: url },
  openGraph: { type: "website", url, siteName: "TroothHurtz", title, description, images: [{ url: image, alt: "TroothHurtz AI Agency Studio" }] },
  twitter: { card: "summary_large_image", title, description, images: [image] },
};

export default async function AgentsLayout({ children }: { children: ReactNode }) {
  await requireProductPage("dashboard-tools");
  return children;
}
