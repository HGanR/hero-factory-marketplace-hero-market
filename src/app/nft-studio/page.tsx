import type { Metadata } from "next";
import Link from "next/link";

const url = "https://troothhurtz.app/nft-studio";
const image = "https://troothhurtz.app/nft-studio-social.png";
const title = "NFT Studio | HERO FACTORY";
const description =
  "Discover NFT Studio by HERO FACTORY. Create, design, and develop your digital assets.";

export const metadata: Metadata = {
  title,
  description,
  alternates: {
    canonical: url,
  },
  openGraph: {
    title,
    description,
    url,
    siteName: "HERO FACTORY",
    type: "website",
    images: [
      {
        url: image,
        alt: "HERO FACTORY NFT Studio",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    images: [image],
  },
};

export default function NFTStudioLandingPage() {
  return (
    <main className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-5xl text-center">
        <img
          src="/nft-studio-social.png"
          alt="HERO FACTORY NFT Studio"
          className="w-full rounded-2xl border border-cyan-400/50 shadow-[0_0_35px_rgba(0,200,255,0.25)]"
        />
        <h1 className="mt-8 text-4xl font-bold">
          NFT Studio
        </h1>
        <p className="mt-4 text-slate-300">
          {description}
        </p>
        <Link
          href="/dashboard/nft-studio"
          className="mt-8 inline-flex rounded-xl border border-cyan-400 bg-cyan-500/10 px-8 py-4 font-semibold text-cyan-200 transition hover:bg-cyan-500/30"
        >
          Enter NFT Studio
        </Link>
      </div>
    </main>
  );
}
