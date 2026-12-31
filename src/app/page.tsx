import type { Metadata } from "next";
import { cityBrowserDraftMode, verseWorldAvailable } from "@/lib/troo-world/city-preview-mode";
import LandingGatewayClient from "./LandingGatewayClient";

const description = "Explore digital trust management, AI agents, business automation, blockchain identity, financial readiness and digital asset creation.";
export const metadata: Metadata = {
  title: { absolute: "TROOTHHURTZ™ | Digital Trust, AI & Business Automation" },
  description,
  alternates: { canonical: "https://troothhurtz.app/" },
  openGraph: { type: "website", url: "https://troothhurtz.app/", siteName: "TroothHurtz", title: "TROOTHHURTZ™ | Digital Trust, AI & Business Automation", description, images: [{url: "/TROOTHHURTZ_SOCIAL_2026.png", alt: "TROOTHHURTZ digital trust ecosystem"}] },
  twitter: {card: "summary_large_image", title: "TROOTHHURTZ™ | Digital Trust, AI & Business Automation", description, images: ["/TROOTHHURTZ_SOCIAL_2026.png"]},
};
const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://troothhurtz.app/#organization",
      "name": "TroothHurtz",
      "url": "https://troothhurtz.app/"
    },
    {
      "@type": "WebSite",
      "@id": "https://troothhurtz.app/#website",
      "name": "TroothHurtz",
      "url": "https://troothhurtz.app/",
      "publisher": {
        "@id": "https://troothhurtz.app/#organization"
      },
      "description": "Digital trust management, AI agents, business automation, digital identity and digital asset tools."
    }
  ]
};

export default function Page() {
  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c") }} />
    <LandingGatewayClient verseAvailable={verseWorldAvailable()} versePreviewLogin={cityBrowserDraftMode()} />
  </>;
}
