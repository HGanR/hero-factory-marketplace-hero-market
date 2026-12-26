"use client";

import { useEffect, useId, useState } from "react";
import {
  BarChart3,
  Bot,
  Globe,
  LayoutDashboard,
  ListTodo,
  Mail,
  Pencil,
  Settings,
  Shield,
  Sparkles,
  TrendingUp,
  Users,
} from "lucide-react";
import {
  EXECUTIVE_SUBJECTS,
  type ExecutiveSubjectConfig,
  type ExecutiveSubjectId,
} from "@/lib/executive-agent/executive-subject-nav";

const ICONS: Record<ExecutiveSubjectId, typeof LayoutDashboard> = {
  command_center: LayoutDashboard,
  crm_intelligence: Users,
  ai_agents: Bot,
  site_builder: Pencil,
  analytics: BarChart3,
  inbox: Mail,
  tasks: ListTodo,
  trust_jarva: Shield,
  revenue_os: TrendingUp,
  smart_trust: Shield,
  troo_town: Globe,
  settings: Settings,
  new_command: Sparkles,
};

type Props = {
  activeSubjectId: ExecutiveSubjectId;
  onSelectSubject: (subject: ExecutiveSubjectConfig) => void;
};

export function ExecutiveSubjectNavBar({ activeSubjectId, onSelectSubject }: Props) {
  const [pinned, setPinned] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [engaged, setEngaged] = useState(false);
  const dockId = useId();
  const open = pinned || revealed || engaged;
  useEffect(() => {
    let previous = window.scrollY;
    let timer: ReturnType<typeof setTimeout>;
    const reveal = () => { setRevealed(true); clearTimeout(timer); timer = setTimeout(() => setRevealed(false), 2200); };
    const move = (event: PointerEvent) => { if (event.clientY >= window.innerHeight - 48) reveal(); };
    const scroll = () => { const next = window.scrollY; if (next > previous) reveal(); previous = next; };
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("scroll", scroll, { passive: true });
    return () => { clearTimeout(timer); window.removeEventListener("pointermove", move); window.removeEventListener("scroll", scroll); };
  }, []);
  return (
    <nav onPointerEnter={() => setEngaged(true)} onPointerLeave={() => setEngaged(false)} onFocusCapture={() => setEngaged(true)} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setEngaged(false); }} className="fixed bottom-0 left-0 right-0 z-30 border-t border-violet-300/60 bg-gradient-to-r from-[#25163f] via-[#17203a] to-[#102d42] shadow-[0_-3px_24px_#8b5cf644] backdrop-blur-xl pb-[env(safe-area-inset-bottom,0px)]" aria-label="Executive desk subjects">
      <div className="absolute bottom-full left-1/2 flex -translate-x-1/2 gap-1">
        <button type="button" aria-controls={dockId} aria-expanded={open} onClick={() => { if (open) { setPinned(false); setRevealed(false); setEngaged(false); } else setPinned(true); }} className="rounded-t-lg border border-violet-300/60 bg-[#17203a] px-4 py-1.5 text-xs font-semibold text-cyan-100 shadow-[0_0_12px_#8b5cf655]">{open ? "↓ Hide command dock" : "↑ Command dock"}</button>
        {open && <button type="button" aria-pressed={pinned} onClick={() => setPinned(value => !value)} className="rounded-t-lg border border-violet-300/60 bg-[#17203a] px-3 text-xs text-cyan-100">{pinned ? "Unpin" : "Pin"}</button>}
      </div>
      <div id={dockId} hidden={!open} className="mx-auto max-w-[1920px] px-2 py-2">
        <div className="flex items-stretch gap-1.5 overflow-x-auto overscroll-x-contain pb-1 scrollbar-thin 2xl:[&>button]:flex-1">
          {EXECUTIVE_SUBJECTS.map(subject => {
            const Icon = ICONS[subject.id];
            const active = activeSubjectId === subject.id;
            const primary = subject.agentSlots[0];
            return <button key={subject.id} type="button" onClick={() => onSelectSubject(subject)} aria-current={active?"page":undefined} aria-label={subject.shortLabel} title={subject.description} className={`group flex min-w-[5.8rem] shrink-0 items-center gap-1.5 rounded-lg border px-2 py-2 text-left transition-all focus-visible:outline focus-visible:outline-cyan-200 ${active ? "border-cyan-200 bg-gradient-to-r from-violet-500/50 to-cyan-400/20 shadow-[0_0_14px_#8b5cf688]" : "border-violet-300/20 bg-violet-300/5 hover:border-cyan-300/70 hover:bg-cyan-400/10 hover:shadow-[0_0_12px_#22d3ee44]"}`}>
                <Icon className="h-4 w-4 shrink-0 text-cyan-200" aria-hidden />
                <span className="min-w-0">
                  <span className="block whitespace-nowrap text-[11px] font-semibold text-slate-100">{subject.shortLabel}</span>
                  {primary && <span className="block max-w-[7rem] truncate text-[9px] uppercase tracking-wide text-violet-200/80">{primary.displayName}</span>}
                </span>
              </button>;
          })}
        </div>
      </div>
    </nav>
  );
}
