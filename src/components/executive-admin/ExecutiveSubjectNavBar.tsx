"use client";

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
  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-30 border-t border-cyan-300/80 bg-gradient-to-r from-[#17112e] via-[#071a2b] to-[#102d40] shadow-[0_-3px_24px_#22d3ee44,inset_0_1px_0_#a855f7] backdrop-blur-xl pb-[env(safe-area-inset-bottom,0px)]"
      aria-label="Executive desk subjects"
    >
      <div className="mx-auto max-w-[1920px] px-2 py-2 sm:px-4">
        <div className="flex items-stretch gap-2 overflow-x-auto overscroll-x-contain pb-1 scrollbar-thin 2xl:[&>button]:flex-1">
          {EXECUTIVE_SUBJECTS.map((subject) => {
            const Icon = ICONS[subject.id];
            const active = activeSubjectId === subject.id;
            const primarySlot = subject.agentSlots[0];
            const secondarySlot = subject.agentSlots[1];

            return (
              <button
                key={subject.id}
                type="button"
                onClick={() => onSelectSubject(subject)}
                aria-current={active ? "page" : undefined}
                aria-label={subject.shortLabel}
                className={`group flex min-w-[5rem] min-h-12 shrink-0 flex-col items-center rounded-xl border px-2 py-2 transition sm:min-w-[5.5rem] sm:px-3 ${
                  active
                    ? "border-cyan-200 bg-gradient-to-b from-cyan-400/25 to-violet-500/15 shadow-[0_0_14px_#22d3ee88,inset_0_0_12px_#22d3ee55]"
                    : "border-cyan-900/60 bg-[#061321] hover:border-cyan-300/70 hover:bg-[#102e42]"
                }`}
              >
                <span className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-[#00A3FF]/25 bg-[#00050A]/90">
                  <Icon
                    className={`h-4 w-4 ${active ? "text-[#00A3FF]" : "text-slate-400 group-hover:text-[#00A3FF]"}`}
                    aria-hidden
                  />
                  {subject.taskBadge != null && subject.taskBadge > 0 ? (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white">
                      {subject.taskBadge}
                    </span>
                  ) : null}
                </span>
                <span
                  className={`mt-1.5 max-w-[5.5rem] truncate text-center text-[11px] font-semibold tracking-wide ${
                    active ? "text-[#00A3FF]" : "text-slate-300 group-hover:text-white"
                  }`}
                >
                  {subject.shortLabel}
                </span>
                {primarySlot ? (
                  <span className="mt-0.5 max-w-[5.5rem] truncate text-center text-[9px] font-semibold uppercase tracking-[0.14em] text-violet-300/90 sm:text-[8px]">
                    {primarySlot.displayName}
                  </span>
                ) : null}
                {primarySlot ? (
                  <span
                    className={`max-w-[5.5rem] truncate text-center text-[9px] uppercase tracking-[0.16em] ${
                      active ? "text-[#00A3FF]/80" : "text-slate-600"
                    }`}
                  >
                    {primarySlot.domainLabel}
                  </span>
                ) : null}
                {secondarySlot && subject.id === "ai_agents" ? (
                  <span className="mt-0.5 hidden text-[9px] text-slate-600 sm:block">
                    +{subject.agentSlots.length - 1} agents
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        <p className="mt-1 hidden text-center text-[9px] text-slate-600 sm:block">
          Skipper nexus · select a subject to open agent chat · admin only
        </p>
      </div>
    </nav>
  );
}
