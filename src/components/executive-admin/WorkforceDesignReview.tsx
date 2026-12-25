"use client";

import {
  parseWorkforceDesignReview,
} from "@/lib/executive-agent/workforce/workforce-design-review";

export function WorkforceDesignReview({
  payloadJson,
}: {
  payloadJson: string;
}) {
  const review = parseWorkforceDesignReview(payloadJson);

  if (!review) {
    return (
      <p role="alert" className="mt-2 rounded-lg border border-red-500/40 p-3 text-red-300">
        Invalid workforce design. Approval unavailable.
      </p>
    );
  }

  const { design } = review;

  return (
    <section className="mt-3 space-y-3 rounded-xl border border-[#00b7ff]/40 bg-slate-950/40 p-3 shadow-[0_0_18px_rgba(0,183,255,0.10)]">
      <header>
        <p className="text-[10px] font-semibold uppercase tracking-widest text-[#00b7ff]">
          SKIPPER — Workforce design review
        </p>
        <h3 className="mt-1 break-words text-sm font-semibold text-white">
          {design.name}
        </h3>
      </header>

      <dl className="space-y-2 text-xs">
        <div>
          <dt className="text-slate-400">Role</dt>
          <dd className="whitespace-pre-wrap break-words text-slate-100">
            {design.role}
          </dd>
        </div>

        <div>
          <dt className="text-slate-400">Runtime classification</dt>
          <dd className="text-slate-100">
            {design.runtimeType}
          </dd>
        </div>

        <div>
          <dt className="text-slate-400">Purpose</dt>
          <dd className="whitespace-pre-wrap break-words text-slate-100">
            {design.purpose}
          </dd>
        </div>
      </dl>

      <div>
        <h4 className="text-xs font-semibold text-[#00b7ff]">
          Complete proposed duties
        </h4>

        <ol className="mt-2 list-decimal space-y-2 pl-5 text-xs text-slate-100">
          {design.duties.map((duty, index) => (
            <li
              key={index}
              className="whitespace-pre-wrap break-words"
            >
              {duty}
            </li>
          ))}
        </ol>
      </div>

      <dl className="space-y-1 border-t border-[#00b7ff]/20 pt-3 text-[11px]">
        {[
          ["Initial status", "Draft"],
          ["Operational authority", "Not granted"],
          ["Building assignment", "Separate approval required"],
          ["Neural education", "Pending"],
          ["Competency examination", "Pending"],
          ["Activation", "Blocked"],
        ].map(([label, value]) => (
          <div key={label} className="flex flex-wrap justify-between gap-2">
            <dt className="text-slate-400">{label}</dt>
            <dd className="text-slate-100">{value}</dd>
          </div>
        ))}
      </dl>

      <p className="rounded-md border border-amber-400/30 bg-amber-950/20 p-2 text-[11px] text-amber-200">
        Design review only. Creation remains disabled pending
        administrator confirmation and isolated database validation.
      </p>
    </section>
  );
}
