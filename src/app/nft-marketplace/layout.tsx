import type { Metadata } from "next";
import type { ReactNode } from "react";

const title = "TROO NFT Studio™";
const description = "Create, Mint & Own Digital Assets.";
const url = "https://troothhurtz.app/nft-marketplace";
const image = "https://troothhurtz.app/nft-studio-social.png";

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: url },
  openGraph: {
    type: "website",
    url,
    siteName: "TroothHurtz",
    title,
    description,
    images: [{ url: image, alt: "TROO NFT Studio™ — Create, Mint & Own Digital Assets." }],
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    images: [image],
  },
};

export default function NFTMarketplaceLayout({ children }: { children: ReactNode }) {
  return children;
}
