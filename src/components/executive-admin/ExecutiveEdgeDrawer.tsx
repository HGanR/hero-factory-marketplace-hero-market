"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

type Props = { side: "left" | "right"; label: string; children: ReactNode; revealSignal?: number };

/** Mouse hover travels from the handle into the scrollable panel without a gap.
 * Touch and keyboard can explicitly toggle; closed contents are inert but stay
 * mounted, preserving vault/form state rather than resetting it on hover. */
export function ExecutiveEdgeDrawer({ side, label, children, revealSignal = 0 }: Props) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [hover, setHover] = useState(false);
  const [explicit, setExplicit] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);
  const [autoOpen, setAutoOpen] = useState(false);
  const open = hover || explicit || focusWithin || autoOpen;
  useEffect(() => {
    if (!revealSignal) return;
    setAutoOpen(true);
    const timer = window.setTimeout(() => setAutoOpen(false), 6500);
    return () => window.clearTimeout(timer);
  }, [revealSignal]);
  function close() {
    setHover(false); setExplicit(false); setFocusWithin(false); setAutoOpen(false);
  }

  const left = side === "left";
  const Chevron = open ? (left ? ChevronLeft : ChevronRight) : (left ? ChevronRight : ChevronLeft);
  return (
    <div
      className={"pointer-events-none absolute inset-y-2 z-30 w-[min(26rem,calc(100%-1rem))] sm:w-[min(26rem,48%)] " + (left ? "left-0" : "right-0")}
      onPointerEnter={e => { if (e.pointerType === "mouse") setHover(true); }}
      onPointerLeave={e => { if (e.pointerType === "mouse") { setHover(false); setExplicit(false); setAutoOpen(false); } }}
      onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); close(); trigger.current?.focus(); } }}
    >
      <button
        ref={trigger}
        type="button"
        aria-controls={id}
        aria-expanded={open}
        aria-label={(open ? "Close " : "Open ") + label}
        title={label}
        onClick={() => { if (open && (explicit || autoOpen || focusWithin)) close(); else if (hover) setExplicit(true); else setExplicit(true); }}
        className={"pointer-events-auto absolute inset-y-auto top-1/2 z-10 flex h-28 w-9 -translate-y-1/2 flex-col items-center justify-center gap-2 border border-violet-400/65 bg-gradient-to-b from-[#302359] to-[#102b47] text-cyan-100 shadow-[0_0_18px_#8b5cf655] transition hover:border-cyan-200 hover:shadow-[0_0_24px_#22d3ee77] focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 " + (left ? "left-0 rounded-r-xl border-l-0" : "right-0 rounded-l-xl border-r-0")}
      >
        <Chevron className="h-4 w-4" aria-hidden />
        <span className="text-[10px] font-semibold uppercase tracking-[.16em] [writing-mode:vertical-rl]">{label}</span>
      </button>
      <section
        id={id}
        aria-label={label}
        aria-hidden={!open}
        inert={!open}
        onFocusCapture={e => { if (e.target.matches(":focus-visible")) setFocusWithin(true); }}
        onBlurCapture={e => { if (!e.currentTarget.contains(e.relatedTarget)) setFocusWithin(false); }}
        style={{ transform: open ? "translateX(0)" : left ? "translateX(-110%)" : "translateX(110%)", opacity: open ? 1 : 0 }}
        className={"absolute inset-y-0 overflow-hidden rounded-xl border border-violet-300/40 bg-gradient-to-br from-[#241b43]/95 via-[#142139]/95 to-[#142c43]/95 shadow-[0_0_28px_#6d28d955,inset_0_0_24px_#38bdf811] backdrop-blur-xl transition-[transform,opacity] duration-300 ease-out motion-reduce:transition-none " + (left ? "left-9 right-0 " : "right-9 left-0 ") + (open ? "pointer-events-auto " : "pointer-events-none")}
      >
        <div className="h-full overflow-y-auto overscroll-contain p-2 sm:p-3">{children}</div>
      </section>
    </div>
  );
}
