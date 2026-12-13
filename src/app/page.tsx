import type { Metadata } from "next";
import LandingGatewayClient from "./LandingGatewayClient";

const description = "Explore Digital Trust, Sovereign ID, Smart Trust OS, AI agents, business growth, financial readiness and digital assets.";
export const metadata: Metadata = {
  title: { absolute: "TROOTHHURTZ™ | Your Digital Trust Ecosystem" },
  description,
  openGraph: { type: "website", url: "https://troothhurtz.app/", siteName: "TroothHurtz", title: "TROOTHHURTZ™ | Your Digital Trust Ecosystem", description, images: [{url: "/TROOTHHURTZ_SOCIAL_2026.png", alt: "TROOTHHURTZ digital trust ecosystem"}] },
  twitter: {card: "summary_large_image", title: "TROOTHHURTZ™ | Your Digital Trust Ecosystem", description, images: ["/TROOTHHURTZ_SOCIAL_2026.png"]},
};
export default function Page(){return <LandingGatewayClient />;}
