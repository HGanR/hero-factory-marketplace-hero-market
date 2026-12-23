import { ExecutiveAgentDashboard } from "@/components/executive-admin/ExecutiveAgentDashboard";

export const dynamic = "force-dynamic";

export default function ExecutiveAgentAdminPage() {
  return <>
    <div className="bg-slate-950 px-4 py-2 text-right"><a href="/admin/executive-agent/merchant-production" className="inline-flex rounded-full border border-cyan-700 px-4 py-1.5 text-sm text-cyan-200">Merchant Production</a></div>
    <ExecutiveAgentDashboard />
  </>;
}
