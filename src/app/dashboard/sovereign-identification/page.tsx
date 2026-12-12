import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { memberProductAccess } from "@/lib/product-entitlements/server";

export const dynamic = "force-dynamic";

export default async function MemberStudioPage() {
  const jar = await cookies();
  if (!await memberProductAccess(jar.get("auth-token")?.value, "sovereign-identification")) redirect("/dashboard");
  return (
    <main className="min-h-screen bg-slate-950 p-4 text-white">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-cyan-200">Sovereign ID Studio</h1>
        <Link href="/dashboard" className="text-cyan-300 underline">Back to dashboard</Link>
      </header>
      <iframe title="Sovereign ID Studio" src="/api/member/sovereign-identification/editor" sandbox="allow-scripts" referrerPolicy="no-referrer" className="h-[80vh] min-h-[480px] w-full rounded-xl border border-cyan-500/40 bg-slate-900" />
    </main>
  );
}
