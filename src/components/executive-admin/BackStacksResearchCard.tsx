"use client";

import { useState, type FormEvent } from "react";
import type { BackStacksReport } from "@/lib/executive-agent/backstacks-research";

export function BackStacksResearchCard() {
  const [query, setQuery] = useState("");
  const [report, setReport] = useState<BackStacksReport | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function search(event: FormEvent) {
    event.preventDefault();
    if (!query.trim() || busy) return;
    setBusy(true); setMessage(""); setReport(null);
    try {
      const response = await fetch("/api/admin/executive-agent/chat", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "BackStacks: " + query.trim(), mode: "read" }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error("Research request failed. Please try again.");
      const insight = result.insights?.find((i: { title: string }) => i.title === "BackStacks");
      if (insight?.data) setReport(insight.data);
      else setMessage(result.answer || "No research report was returned.");
    } catch { setMessage("BackStacks could not complete the request. Please try again."); }
    finally { setBusy(false); }
  }
  return (
    <section className="mt-8 rounded-xl border border-[#00A3FF]/35 bg-slate-950/60 p-4" aria-labelledby="backstacks-heading">
      <h2 id="backstacks-heading" className="text-sm font-semibold uppercase tracking-[0.16em] text-cyan-300">Intelligence resources · BackStacks</h2>
      <p className="mt-2 text-xs text-slate-300">Independent public-source search, word origins, dated mentions, institutions and archived pages.</p>
      <p className="mt-1 text-xs text-slate-400">Public queries only. Your search terms are sent to external research providers. Do not enter client data, private identifiers or secrets.</p>
      <form className="mt-3 flex flex-wrap gap-2" onSubmit={search}>
        <input aria-label="Public research topic" className="min-w-0 flex-1 rounded-lg border border-cyan-500/30 bg-slate-900 px-3 py-2 text-sm text-slate-100" placeholder="e.g. history of barter" value={query} maxLength={300} onChange={e => setQuery(e.target.value)} required />
        <button type="submit" disabled={busy || !query.trim()} className="rounded-lg border border-cyan-300/60 bg-cyan-600/25 px-4 py-2 text-sm font-semibold text-cyan-100 disabled:opacity-40">{busy ? "Researching…" : "Research"}</button>
      </form>
      <p className="mt-2 text-[11px] text-slate-400">Command: Skipper, use BackStacks to research [topic].</p>
      {message && <p role="status" className="mt-3 text-sm text-amber-200">{message}</p>}
      {report && (
        <div className="mt-4 space-y-4 text-sm text-slate-200" aria-live="polite">
          <p>{report.sources.length} public results · {report.providers.join(", ") || "No providers responded"}</p>
          {!!report.unavailable.length && <p className="text-xs text-amber-200">Unavailable: {report.unavailable.join(", ")}</p>}
          {!report.sources.length && <p>No matching public results. Try a different query.</p>}
          {report.etymology && <div><h3 className="font-semibold text-cyan-300">Word origin</h3><p>{report.etymology.text}</p><a className="text-cyan-300 underline" href={report.etymology.url} target="_blank" rel="noopener noreferrer">Wiktionary source</a></div>}
          {!!report.timeline.length && <details><summary className="cursor-pointer font-semibold text-cyan-300">Dated mentions ({report.timeline.length})</summary><p className="text-xs text-slate-400">Extracted date references; not independently verified chronology.</p><ul className="mt-2 space-y-2">{report.timeline.map((item,i) => <li key={i}><strong>{item.year}</strong> — {item.text} <a className="text-cyan-300 underline" href={item.url} target="_blank" rel="noopener noreferrer">Source</a></li>)}</ul></details>}
          {!!report.institutions.length && <details><summary className="cursor-pointer font-semibold text-cyan-300">Institutions mentioned ({report.institutions.length})</summary><p className="text-xs text-slate-400">Article mentions only; not proof of involvement or affiliation.</p><ul className="mt-2 space-y-1">{report.institutions.map(item => <li key={item.name}><a className="text-cyan-300 underline" href={item.url} target="_blank" rel="noopener noreferrer">{item.name}</a></li>)}</ul></details>}
          <ul className="space-y-3">{report.sources.map(item => <li key={item.url} className="rounded-lg border border-slate-700 p-3"><a className="break-words font-semibold text-cyan-300 underline" href={item.url} target="_blank" rel="noopener noreferrer">{item.title}</a><p className="text-xs text-slate-400">{item.provider}</p><p className="mt-1">{item.snippet}</p></li>)}</ul>
        </div>
      )}
    </section>
  );
}
