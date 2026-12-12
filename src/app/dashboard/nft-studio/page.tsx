import MemberProjectEditor from "./MemberProjectEditor";
import Link from "next/link";
import { cookies } from "next/headers";
import type { Metadata } from "next";
import AccessDeniedPage from "../../access-denied/page";
import { memberProductAccess } from "@/lib/product-entitlements/server";

export const dynamic = "force-dynamic";
const url = "https://troothhurtz.app/dashboard/nft-studio";
const image = "https://troothhurtz.app/nft-studio-social.png";
const title = "NFT Studio | HERO FACTORY";
const description = "Design and develop digital assets with NFT Studio.";
export const metadata: Metadata = {
  title, description,
  alternates: { canonical: url },
  openGraph: { title, description, url, type: "website", siteName: "TroothHurtz", images: [{ url: image, width: 1672, height: 941, alt: "NFT Studio" }] },
  twitter: { card: "summary_large_image", title, description, images: [image] },
};

export default async function MemberStudioPage() {
  const jar = await cookies();
  if (!await memberProductAccess(jar.get("auth-token")?.value, "nft-studio")) return <AccessDeniedPage />;
  return (
    <main className="min-h-screen bg-slate-950 p-4 text-white">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-cyan-200">NFT Studio</h1>
        <Link href="/dashboard" className="text-cyan-300 underline">Back to dashboard</Link>
      </header>
      <MemberProjectEditor />
    </main>
  );
}
