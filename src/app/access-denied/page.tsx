import Link from "next/link";
import { LockKeyhole } from "lucide-react";

export default function AccessDeniedPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-12 text-slate-100">
      <section className="w-full max-w-lg rounded-2xl border border-cyan-400/60 bg-slate-900/80 p-6 text-center shadow-[0_0_36px_rgba(34,211,238,0.15)] sm:p-10">
        <LockKeyhole aria-hidden="true" className="mx-auto mb-6 h-12 w-12 text-cyan-300" />
        <h1 className="mb-4 text-2xl font-semibold text-cyan-100 sm:text-3xl">Access Restricted</h1>
        <p className="mb-8 leading-relaxed text-slate-300">Your account does not currently have permission to access this feature. Please contact the administrator.</p>
        <Link href="/dashboard" className="inline-flex min-h-12 items-center justify-center rounded-xl border border-cyan-400 bg-cyan-950 px-6 py-3 font-semibold text-cyan-100 hover:bg-cyan-900 focus-visible:ring-2 focus-visible:ring-cyan-300">Return to Dashboard</Link>
      </section>
    </main>
  );
}
