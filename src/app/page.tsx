import type { Metadata } from "next";
import LandingGatewayClient from "./LandingGatewayClient";

const description = "Explore digital trust management, AI agents, business automation, blockchain identity, financial readiness and digital asset creation.";
export const metadata: Metadata = {
  title: { absolute: "TROOTHHURTZ™ | Digital Trust, AI & Business Automation" },
  description,
  alternates: { canonical: "https://troothhurtz.app/" },
  openGraph: { type: "website", url: "https://troothhurtz.app/", siteName: "TroothHurtz", title: "TROOTHHURTZ™ | Digital Trust, AI & Business Automation", description, images: [{url: "/TROOTHHURTZ_SOCIAL_2026.png", alt: "TROOTHHURTZ digital trust ecosystem"}] },
  twitter: {card: "summary_large_image", title: "TROOTHHURTZ™ | Digital Trust, AI & Business Automation", description, images: ["/TROOTHHURTZ_SOCIAL_2026.png"]},
};
export default function Page(){return <LandingGatewayClient />;}
