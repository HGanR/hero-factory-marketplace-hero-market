"use client";

import { useState } from "react";

import {
  prepareVisualWorkforceDesign,
} from "@/lib/executive-agent/workforce/workforce-visual-design";

const fieldClass =
  "mt-1 w-full rounded-lg border border-cyan-400/25 bg-slate-950/60 px-3 py-2 text-sm text-white outline-none transition focus:border-cyan-300";

export function WorkforceCreationStudio() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [purpose, setPurpose] = useState("");
  const [runtimeType, setRuntimeType] =
    useState("general");
  const [dutiesText, setDutiesText] = useState("");

  const [review, setReview] = useState<
    ReturnType<typeof prepareVisualWorkforceDesign> | null
  >(null);

  const [notice, setNotice] = useState("");

  function invalidateReview() {
    setReview(null);
    setNotice("");
  }

  function prepare() {
    setNotice("");
    setReview(prepareVisualWorkforceDesign({
      name,
      role,
      purpose,
      runtimeType,
      dutiesText,
    }));
  }

  async function copyCommand() {
    if (!review?.ok) return;

    try {
      await navigator.clipboard.writeText(review.command);
      setNotice("Structured command copied.");
    } catch {
      setNotice("Clipboard unavailable. Copy the displayed command manually.");
    }
  }

  return (
    <section className="rounded-xl border border-cyan-400/30 bg-slate-950/40 p-4">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="skipper-workforce-creation-studio"
        onClick={() => setOpen(value => !value)}
        className="w-full rounded-lg border border-yellow-300/60 bg-yellow-400/10 px-4 py-3 text-left text-sm font-semibold text-yellow-200 transition hover:bg-yellow-400/20"
      >
        WORKFORCE CREATION STUDIO
        <span className="float-right">
          {open ? "−" : "+"}
        </span>
      </button>

      {open && (
        <div
          id="skipper-workforce-creation-studio"
          className="mt-4 space-y-4"
        >
          <p className="text-xs text-cyan-300">
            Design a governed draft agent. No operational
            authority is granted by this studio.
          </p>

          <label className="block text-xs text-slate-300">
            Agent name
            <input
              className={fieldClass}
              value={name}
              maxLength={120}
              onChange={event => {
                setName(event.target.value);
                invalidateReview();
              }}
              placeholder="TROO AI Studios Receptionist"
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs text-slate-300">
              Professional role
              <input
                className={fieldClass}
                value={role}
                maxLength={120}
                onChange={event => {
                  setRole(event.target.value);
                  invalidateReview();
                }}
              />
            </label>

            <label className="block text-xs text-slate-300">
              Runtime classification
              <select
                className={fieldClass}
                value={runtimeType}
                onChange={event => {
                  setRuntimeType(event.target.value);
                  invalidateReview();
                }}
              >
                <option value="general">General agent</option>
                <option value="receptionist">Receptionist</option>
                <option value="concierge">Concierge</option>
              </select>
            </label>
          </div>

          <label className="block text-xs text-slate-300">
            Agent purpose
            <textarea
              className={fieldClass}
              value={purpose}
              maxLength={255}
              rows={3}
              onChange={event => {
                setPurpose(event.target.value);
                invalidateReview();
              }}
            />
          </label>

          <label className="block text-xs text-slate-300">
            Proposed duties — one per line
            <textarea
              className={fieldClass}
              value={dutiesText}
              maxLength={11000}
              rows={6}
              onChange={event => {
                setDutiesText(event.target.value);
                invalidateReview();
              }}
              placeholder={"Explain approved services.\nAssist visitors with consultation intake."}
            />
          </label>

          <dl className="grid gap-2 rounded-lg border border-cyan-400/20 p-3 text-xs sm:grid-cols-2">
            {[
              ["Initial status", "Draft"],
              ["Operational authority", "Not granted"],
              ["Building assignment", "Separate approval"],
              ["Knowledge education", "Pending"],
              ["Competency examination", "Pending"],
              ["Activation", "Blocked"],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-slate-400">{label}</dt>
                <dd className="mt-1 text-cyan-100">{value}</dd>
              </div>
            ))}
          </dl>

          <button
            type="button"
            onClick={prepare}
            className="w-full rounded-lg bg-yellow-400 px-4 py-3 text-sm font-bold text-slate-950 transition hover:bg-yellow-300"
          >
            PREPARE AGENT DESIGN
          </button>

          {review && !review.ok && (
            <ul role="alert" className="space-y-1 text-xs text-amber-300">
              {review.issues.map((issue, index) => (
                <li key={index}>
                  {issue.field}: {issue.message}
                </li>
              ))}
            </ul>
          )}

          {review?.ok && (
            <div className="space-y-3 rounded-xl border border-cyan-300/40 bg-cyan-950/20 p-4">
              <h3 className="break-words font-semibold text-cyan-100">
                {review.design.name}
              </h3>

              <p className="break-words text-xs text-slate-300">
                {review.design.role} · {review.design.runtimeType}
              </p>

              <p className="whitespace-pre-wrap break-words text-sm text-slate-100">
                {review.design.purpose}
              </p>

              <ol className="list-decimal space-y-2 pl-5 text-xs text-slate-200">
                {review.design.duties.map((duty, index) => (
                  <li key={index} className="break-words">
                    {duty}
                  </li>
                ))}
              </ol>

              <label className="block text-xs text-slate-300">
                Validated structured command
                <textarea
                  readOnly
                  value={review.command}
                  rows={4}
                  className={fieldClass}
                />
              </label>

              <button
                type="button"
                onClick={() => void copyCommand()}
                className="w-full rounded-lg border border-cyan-400/40 px-4 py-2 text-xs text-cyan-200 transition hover:bg-cyan-400/10"
              >
                COPY STRUCTURED COMMAND
              </button>

              {notice && (
                <p role="status" className="text-xs text-cyan-200">
                  {notice}
                </p>
              )}
            </div>
          )}

          <p className="text-xs text-amber-200">
            Design preparation only. Approval submission,
            persistence and activation are not enabled here.
          </p>
        </div>
      )}
    </section>
  );
}
