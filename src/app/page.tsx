import type { Metadata } from "next";
import LandingGatewayClient from "./LandingGatewayClient";

const description = "Explore AI agents, business automation, digital trust, blockchain identity, financial readiness, digital assets and browser-based 3D business experiences.";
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
      "description": description
    },
    {
      "@type": "ItemList",
      "@id": "https://troothhurtz.app/#public-services",
      "name": "TROOTHHURTZ public services and industry demonstrations",
      "itemListElement": [
        {
          "@type": "ListItem",
          "position": 1,
          "name": "Smart Trust OS",
          "url": "https://troothhurtz.app/smart-trust"
        },
        {
          "@type": "ListItem",
          "position": 2,
          "name": "Digital Sovereignty",
          "url": "https://troothhurtz.app/digital-sovereignty"
        },
        {
          "@type": "ListItem",
          "position": 3,
          "name": "AI Agent Services",
          "url": "https://troothhurtz.app/ai-agent-services"
        },
        {
          "@type": "ListItem",
          "position": 4,
          "name": "Real estate agent demo",
          "url": "https://troothhurtz.app/for-realtors"
        },
        {
          "@type": "ListItem",
          "position": 5,
          "name": "Salon professional demo",
          "url": "https://troothhurtz.app/for-salon-professionals"
        },
        {
          "@type": "ListItem",
          "position": 6,
          "name": "Insurance broker demo",
          "url": "https://troothhurtz.app/for-insurance-brokers"
        },
        {
          "@type": "ListItem",
          "position": 7,
          "name": "Transportation service demo",
          "url": "https://troothhurtz.app/for-transportation-services"
        },
        {
          "@type": "ListItem",
          "position": 8,
          "name": "Tax professional demo",
          "url": "https://troothhurtz.app/for-tax-professionals"
        },
        {
          "@type": "ListItem",
          "position": 9,
          "name": "Barbershop demo",
          "url": "https://troothhurtz.app/for-barbershops"
        },
        {
          "@type": "ListItem",
          "position": 10,
          "name": "Mechanic and auto specialist demo",
          "url": "https://troothhurtz.app/for-mechanics"
        }
      ]
    }
  ]
};

export default function Page() {
  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c") }} />
    <LandingGatewayClient />
  </>;
}
