"use client";

import type { ReactNode } from "react";
import { FinancialReadinessProvider } from "./FinancialReadinessProvider";

export function FinancialReadinessLayoutClient({ children }: { children: ReactNode }) {
  return (
    <FinancialReadinessProvider>
      <div className="relative isolate min-h-screen bg-slate-950 text-slate-100">
        <svg aria-hidden="true" focusable="false" className="pointer-events-none fixed inset-0 h-full w-full" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="fr-office-sky" x2="0" y2="1"><stop stopColor="#203e59"/><stop offset="1" stopColor="#83a5b4"/></linearGradient>
            <linearGradient id="fr-office-floor" x2="0" y2="1"><stop stopColor="#354554"/><stop offset="1" stopColor="#101923"/></linearGradient>
          </defs>
          <rect width="1440" height="900" fill="#172635"/>
          <path d="M0 0H1440L1160 145H280Z" fill="#263746"/>
          <rect x="280" y="145" width="880" height="470" fill="url(#fr-office-sky)"/>
          <g fill="#344e62"><path d="M300 615V380H390V615M410 615V310H490V615M520 615V430H610V615M650 615V350H735V615M770 615V270H850V615M880 615V400H970V615M1000 615V325H1130V615"/></g>
          <g stroke="#182b3a" strokeWidth="14" fill="none"><rect x="280" y="145" width="880" height="470"/><path d="M500 145V615M720 145V615M940 145V615M280 380H1160"/></g>
          <path d="M0 0L280 145V615L0 900Z M1440 0L1160 145V615L1440 900Z" fill="#23313e"/>
          <path d="M280 615H1160L1440 900H0Z" fill="url(#fr-office-floor)"/>
          <g stroke="#52616a" strokeOpacity=".4"><path d="M720 615L120 900M720 615L480 900M720 615L960 900M720 615L1320 900M200 700H1240M100 800H1340"/></g>
          <path d="M0 720L230 650L390 720L120 840L0 800Z" fill="#5a4940"/><path d="M0 800L120 840L390 720V750L120 875L0 835Z" fill="#302b29"/>
          <path d="M1240 630H1360V760H1240Z" fill="#34434c"/><path d="M1300 630V500M1300 580Q1210 560 1240 500Q1300 510 1300 580M1300 550Q1380 480 1390 540Q1360 590 1300 550" stroke="#53776a" strokeWidth="12" fill="#53776a"/>
          <path d="M430 80H1010" stroke="#c5e3e8" strokeWidth="5" strokeLinecap="round"/>
        </svg>
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 bg-slate-950/80" />
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 opacity-40"
          style={{
            backgroundImage:
              "radial-gradient(ellipse 80% 50% at 50% -20%, rgba(0,209,255,0.12), transparent), radial-gradient(ellipse 60% 40% at 100% 50%, rgba(139,92,246,0.08), transparent)",
          }}
        />
        <div className="relative">{children}</div>
      </div>
    </FinancialReadinessProvider>
  );
}
