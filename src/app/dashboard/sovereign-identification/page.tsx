import MemberProjectEditor from "./MemberProjectEditor";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { memberProductAccess } from "@/lib/product-entitlements/server";

export const dynamic = "force-dynamic";

export default async function MemberStudioPage() {
  const jar = await cookies();
  if (!await memberProductAccess(jar.get("auth-token")?.value, "sovereign-identification")) redirect("/access-denied");
  return (
    <main className="min-h-screen bg-slate-950 p-4 text-white">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-cyan-200">Sovereign ID Studio</h1>
        <Link href="/dashboard" className="text-cyan-300 underline">Back to dashboard</Link>
      </header>
      <MemberProjectEditor />
    </main>
  );
}
