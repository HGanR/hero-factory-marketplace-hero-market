"use client";
import type { ReactNode } from "react";
import { FinancialReadinessProvider } from "./FinancialReadinessProvider";

export function FinancialReadinessLayoutClient({ children }: { children: ReactNode }) {
  return (
    <div className="relative isolate min-h-screen bg-[#080e25] text-slate-100">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 bg-cover bg-center bg-no-repeat" style={{ backgroundImage: "url('/FRC.png')" }} />
      <div className="relative"><FinancialReadinessProvider>{children}</FinancialReadinessProvider></div>
    </div>
  );
}
