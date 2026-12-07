"use client";
import type { ReactNode } from "react";
import { FinancialReadinessProvider } from "./FinancialReadinessProvider";

const towers = Array.from({length: 85}, (_, i) => {
  const layer = Math.floor(i / 29);
  const j = i % 29;
  const w = 22 + (i * 17 % 34) + layer * 12;
  const h = 45 + (i * 73 % 190) + layer * 65;
  return { x: 105 + j * 44 + (i * 13 % 23), y: 580 + layer * 65 - h, w, h, layer, i };
});

export function FinancialReadinessLayoutClient({ children }: { children: ReactNode }) {
  return (
    <div className="relative isolate min-h-screen bg-[#080e25] text-slate-100">
      <svg aria-hidden="true" focusable="false" className="pointer-events-none fixed inset-0 h-full w-full" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="fr-sky" x2="0" y2="1"><stop stopColor="#183d91"/><stop offset=".55" stopColor="#65549c"/><stop offset="1" stopColor="#f095bd"/></linearGradient>
          <linearGradient id="fr-glass"><stop stopColor="#13264f"/><stop offset=".45" stopColor="#4169a4"/><stop offset="1" stopColor="#101b40"/></linearGradient>
          <linearGradient id="fr-floor" x2="0" y2="1"><stop stopColor="#31466d"/><stop offset="1" stopColor="#080e22"/></linearGradient>
          <linearGradient id="fr-wall"><stop stopColor="#080e23"/><stop offset="1" stopColor="#33466b"/></linearGradient>
          <radialGradient id="fr-light"><stop stopColor="#50ddff" stopOpacity=".7"/><stop offset="1" stopColor="#50ddff" stopOpacity="0"/></radialGradient>
          <filter id="fr-glow" x="-50%" y="-100%" width="200%" height="300%"><feGaussianBlur stdDeviation="5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
          <clipPath id="fr-window"><path d="M115 110H1325V675H115Z"/></clipPath>
        </defs>
        <rect width="1440" height="900" fill="#101a35"/>
        <g clipPath="url(#fr-window)">
          <rect x="115" y="110" width="1210" height="565" fill="url(#fr-sky)"/>
          <ellipse cx="1040" cy="420" rx="410" ry="180" fill="url(#fr-light)"/>
          {towers.map(({x,y,w,h,layer,i}) => <g key={i} opacity={.58+layer*.2}>
            <path d={`M${x} ${y}l${w*.28} -12h${w}v${h}l-${w*.28} 12Z`} fill="#142342"/>
            <rect x={x} y={y} width={w} height={h} fill="url(#fr-glass)" stroke="#6587ba" strokeWidth=".6"/>
            <path d={`M${x+3} ${y+3}v${h-6}`} stroke={i%3===0?"#f58de8":"#53dfff"} strokeWidth={layer===2?2:1} opacity=".8"/>
            {Array.from({length:Math.floor(h/12)},(_,k)=><path key={k} d={`M${x+7} ${y+8+k*12}h${w-14}`} stroke={(k+i)%4===0?"#ffc3e9":"#70d9ff"} strokeWidth="2" strokeDasharray="4 5" opacity={.35+(k%3)*.2}/>)}
          </g>)}
          <path d="M850 670L950 300H1060L1170 670Z" fill="url(#fr-glass)" stroke="#6acfff" strokeWidth="2"/>
          <path d="M950 300L985 255H1030L1060 300" fill="#324b85" stroke="#7be7ff"/>
          <g fill="#ffd2fa" stroke="#f78de8" strokeWidth="1" fontFamily="Arial,sans-serif" fontWeight="800" textAnchor="middle" filter="url(#fr-glow)">
            <text x="1005" y="365" fontSize="53">TROO</text><text x="1005" y="416" fontSize="53">TOWN</text>
          </g>
          <path d="M970 440V660M1040 440V660" stroke="#51dcff" strokeWidth="4" filter="url(#fr-glow)"/>
        </g>
        <path d="M0 0H1440L1325 110H115Z" fill="url(#fr-wall)"/>
        <path d="M0 0L115 110V675L0 900Z M1440 0L1325 110V675L1440 900Z" fill="url(#fr-wall)"/>
        <path d="M115 675H1325L1440 900H0Z" fill="url(#fr-floor)"/>
        <g stroke="#91b8e8" strokeOpacity=".2" fill="none"><path d="M720 675L180 900M720 675L480 900M720 675L960 900M720 675L1260 900M80 750H1360M35 830H1405"/></g>
        <g stroke="#111d36" strokeWidth="13" fill="none"><rect x="115" y="110" width="1210" height="565"/><path d="M415 110V675M720 110V675M1025 110V675"/></g>
        <g stroke="#75e5ff" strokeWidth="3" fill="none" filter="url(#fr-glow)"><path d="M30 22L135 105H1305L1410 22M115 675H1325M0 865L115 675M1440 865L1325 675"/></g>
        <path d="M0 748L260 690L445 760L155 855L0 815Z" fill="url(#fr-glass)" stroke="#7597c9" strokeWidth="2"/>
        <path d="M0 815L155 855L445 760V790L155 888L0 847Z" fill="#101b34" stroke="#58c8ef" strokeWidth="2"/>
        <path d="M90 748L135 690L235 705L192 766Z" fill="#142846" stroke="#6ddfff" strokeWidth="2"/>
        <path d="M1200 750H1320L1300 875H1220Z" fill="url(#fr-glass)" stroke="#789bc6"/>
        <g stroke="#429c9b" strokeWidth="8" fill="none"><path d="M1260 750Q1210 650 1165 635M1260 750Q1300 650 1360 625M1260 750V600"/></g>
      </svg>
      <div aria-hidden="true" className="pointer-events-none fixed inset-0" style={{background:"linear-gradient(180deg,rgba(8,14,37,.32),rgba(8,14,37,.12) 45%,rgba(8,14,37,.45))"}} />
      <div className="relative"><FinancialReadinessProvider>{children}</FinancialReadinessProvider></div>
    </div>
  );
}
