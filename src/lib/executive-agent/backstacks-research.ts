/** BackStacks public-source adapter. Never receives CRM, credentials, or chat history. */
export type BackStacksSource = { title: string; url: string; snippet: string; provider: string };
export type BackStacksReport = {
  query: string; sources: BackStacksSource[]; providers: string[]; unavailable: string[];
  etymology: { text: string; url: string } | null;
  timeline: { year: string; text: string; url: string }[];
  institutions: { name: string; url: string }[];
  archive: boolean;
};
export function parseBackStacksCommand(prompt: string): string | null {
  const match = prompt.trim().match(/^(?:skipper[,\s]+)?(?:back\s*stacks\s*:\s*|(?:use|ask|have)\s+back\s*stacks\s+(?:to\s+)?(?:research|search(?: for)?|investigate)\s+)([\s\S]*)$/i);
  return match ? match[1].trim() : null;
}
export function validateBackStacksQuery(query: string): string {
  const q = query.trim();
  if (!q || q.length > 300 || /[\r\n\x00-\x1f]/.test(q)) throw new Error("Enter a public research query of 1–300 characters.");
  if (/\b[^\s@]+@[^\s@]+\.[^\s@]+\b|\b(?:password|api[_ -]?key|secret|bearer|access[_ -]?token)\s*[:=]|\b0x[0-9a-f]{40}\b/i.test(q)) throw new Error("Remove private identifiers or credentials before searching.");
  return q;
}
const clean = (value: unknown, max = 320) => String(value ?? "").replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim().slice(0, max);
function publicLink(value: unknown): string | null {
  try {
    const u = new URL(String(value));
    if (!["https:", "http:"].includes(u.protocol) || u.username || u.password) return null;
    const h = u.hostname.toLowerCase();
    if (!h.includes(".") || /^(?:\d|\[)|(?:^|\.)(?:localhost|local|internal|test|invalid)$/.test(h)) return null;
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|mc_)/i.test(k)) u.searchParams.delete(k);
    u.hash = "";
    return u.toString();
  } catch { return null; }
}
function wikiUrl(host: string, title: string) { return `https://${host}/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`; }
function endpoint(base: string, params: Record<string, string>) {
  const u = new URL(base);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
}
async function json(url: string, fetcher: typeof fetch): Promise<any> {
  const response = await fetcher(url, { signal: AbortSignal.timeout(7000), redirect: "error", cache: "no-store", headers: { Accept: "application/json", "User-Agent": "Troothhurtz-BackStacks/1.0 (public research; https://troothhurtz.app)" } });
  if (!response.ok || !response.body) throw new Error("Provider unavailable");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = []; let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((bytes += value.byteLength) > 2_000_000) throw new Error("Provider response too large");
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  const decoder = new TextDecoder();
  return JSON.parse(chunks.map(c => decoder.decode(c, { stream: true })).join("") + decoder.decode());
}
function source(title: unknown, url: unknown, snippet: unknown, provider: string): BackStacksSource | null {
  const safe = publicLink(url);
  const name = clean(title, 180);
  return safe && name && !/\b(?:doubleclick\.net|googlesyndication\.com)\b/i.test(new URL(safe).hostname) ? { title: name, url: safe, snippet: clean(snippet), provider } : null;
}
export async function researchBackStacks(raw: string, fetcher: typeof fetch = fetch): Promise<BackStacksReport> {
  const query = validateBackStacksQuery(raw);
  const report: BackStacksReport = { query, sources: [], providers: [], unavailable: [], etymology: null, timeline: [], institutions: [], archive: false };
  async function call<T>(name: string, task: () => Promise<T>): Promise<T | null> {
    try { const data = await task(); report.providers.push(name); return data; }
    catch { report.unavailable.push(name); return null; }
  }
  const add = (s: BackStacksSource | null) => { if (s && !report.sources.some(v => v.url === s.url)) report.sources.push(s); };
  if (/^https?:\/\//i.test(query)) {
    const url = publicLink(query);
    if (!url || new URL(url).search) throw new Error("Use a public URL without credentials or query parameters.");
    report.archive = true;
    const data = await call("Internet Archive", () => json(endpoint("https://archive.org/wayback/available", { url }), fetcher));
    const snapshot = data?.archived_snapshots?.closest;
    if (snapshot?.available) add(source("Wayback Machine snapshot", snapshot.url, snapshot.timestamp, "Internet Archive"));
    return report;
  }
  // Search filters are forwarded to optionally configured SearXNG; fallback uses public keywords.
  const site = query.match(/(?:^|\s)site:([\w.-]+)/i)?.[1]?.toLowerCase();
  const filetype = query.match(/(?:^|\s)filetype:([a-z0-9]+)/i)?.[1]?.toLowerCase();
  const excluded = [...query.matchAll(/(?:^|\s)-([\w-]+)/g)].map(m => m[1].toLowerCase());
  const keywords = query.replace(/(?:^|\s)(?:site:[\w.-]+|filetype:[a-z0-9]+|-[\w-]+)/gi, " ").trim();
  if (!keywords) throw new Error("Include a research topic, not only search filters.");
  const mw = (host: string, params: Record<string, string>) => json(endpoint(`https://${host}/w/api.php`, { format: "json", formatversion: "2", ...params }), fetcher);
  const [wiki, hn, books, dictionary, meta] = await Promise.all([
    call("Wikipedia", () => mw("en.wikipedia.org", { action: "query", generator: "search", gsrsearch: keywords, gsrlimit: "5", prop: "extracts", explaintext: "1", exintro: "1", exchars: "500", exlimit: "5" })),
    call("Hacker News", () => json(endpoint("https://hn.algolia.com/api/v1/search", { query: keywords, tags: "story", hitsPerPage: "5" }), fetcher)),
    call("Open Library", () => json(endpoint("https://openlibrary.org/search.json", { q: keywords, limit: "5", fields: "key,title,author_name,first_publish_year" }), fetcher)),
    call("Wiktionary", () => mw("en.wiktionary.org", { action: "query", prop: "extracts", explaintext: "1", titles: keywords.toLowerCase(), redirects: "1" })),
    // A deployment-controlled optional HTTPS SearXNG endpoint, never a user-supplied URL.
    process.env.BACKSTACKS_SEARXNG_URL ? call("SearXNG", async () => {
      const base = new URL(process.env.BACKSTACKS_SEARXNG_URL!);
      if (base.protocol !== "https:" || base.username || base.password) throw new Error("Invalid configuration");
      return json(endpoint(base.toString(), { q: query, format: "json" }), fetcher);
    }) : Promise.resolve(null),
  ]);
  const pages = Array.isArray(wiki?.query?.pages) ? wiki.query.pages : [];
  pages.sort((a: any, b: any) => (a.index ?? 99) - (b.index ?? 99));
  for (const p of pages.slice(0, 5)) add(source(p.title, wikiUrl("en.wikipedia.org", p.title), p.extract, "Wikipedia"));
  for (const h of (hn?.hits ?? []).slice(0, 5)) add(source(h.title, h.url || `https://news.ycombinator.com/item?id=${h.objectID}`, h.story_text || "", "Hacker News"));
  for (const b of (books?.docs ?? []).slice(0, 5)) add(source(b.title, `https://openlibrary.org${b.key}`, [b.author_name?.join(", "), b.first_publish_year].filter(Boolean).join(" · "), "Open Library"));
  for (const m of (meta?.results ?? []).slice(0, 12)) add(source(m.title, m.url, m.content, "SearXNG"));
  const word = dictionary?.query?.pages?.[0];
  const etym = String(word?.extract ?? "").match(/\n={2,}\s*Etymology[^\n]*?={2,}\s*\n([\s\S]*?)(?=\n={2,}|$)/i);
  if (etym && !word?.missing) report.etymology = { text: clean(etym[1], 1400), url: wikiUrl("en.wiktionary.org", word.title) };
  if (pages[0]?.title) {
    const full = await call("Wikipedia dossier", () => mw("en.wikipedia.org", { action: "query", prop: "extracts", explaintext: "1", titles: pages[0].title, redirects: "1" }));
    const p = full?.query?.pages?.[0];
    const url = wikiUrl("en.wikipedia.org", p?.title || pages[0].title);
    const sentences = String(p?.extract ?? "").slice(0, 120000).replace(/\n+/g, " ").split(/(?<=[.!?])\s+(?=[A-Z])/).filter(x => x.length >= 40 && x.length <= 420);
    const dated = sentences.flatMap(text => {
      const years = [...text.matchAll(/\b(\d{1,4})\s*(BC|BCE|AD|CE)\b|\b(1\d{3}|20\d{2})\b/g)].map(m => ({ year: m[0], sort: m[2] === "BC" || m[2] === "BCE" ? -Number(m[1]) : Number(m[1] || m[3]) })).filter(v => v.sort <= new Date().getUTCFullYear()).sort((a,b) => a.sort-b.sort);
      return years.length ? [{ ...years[0], text, url }] : [];
    }).sort((a,b) => a.sort-b.sort);
    report.timeline = dated.filter((v,i) => !dated.slice(0,i).some(x => x.text === v.text)).slice(0,12).map(({ year, text, url }) => ({ year, text, url }));
    const names = new Set<string>();
    for (const text of sentences) for (const m of text.matchAll(/\b(?:[A-Z][\w&'.-]*\s+){1,4}(?:Department|Ministry|Agency|Administration|Bureau|Commission|Council|Office|Authority|University|Institute|College|Society|Association|Organization|Foundation|Corporation|Court|Museum|Library)\b/g)) names.add(m[0]);
    report.institutions = [...names].slice(0, 15).map(name => ({ name, url }));
  }
  report.sources = report.sources.filter(s => {
    const u = new URL(s.url);
    return (!site || u.hostname === site || u.hostname.endsWith("." + site)) && (!filetype || u.pathname.toLowerCase().endsWith("." + filetype)) && !excluded.some(x => (s.title + " " + s.snippet).toLowerCase().includes(x));
  }).slice(0, 15);
  // The dossier derives from the general Wikipedia article, not filtered results.
  if (site || filetype || excluded.length) { report.etymology = null; report.timeline = []; report.institutions = []; }
  return report;
}
export function backStacksAnswer(r: BackStacksReport): string {
  const lines = [`BackStacks research: ${r.query}`, r.sources.length ? `${r.sources.length} public source(s) found.` : "No matching public sources returned."];
  if (r.unavailable.length) lines.push("Unavailable providers: " + r.unavailable.join(", ") + ".");
  if (r.etymology) lines.push("Word origin: " + r.etymology.text.slice(0, 500) + " — " + r.etymology.url);
  for (const s of r.sources.slice(0, 6)) lines.push(s.title + " (" + s.provider + "): " + s.url + (s.snippet ? " — " + s.snippet : ""));
  if (r.timeline.length) lines.push("Dated mentions (heuristic, not verified chronology): " + r.timeline.slice(0,3).map(v => v.year + " — " + v.text + " " + v.url).join("\n"));
  if (r.institutions.length) lines.push("Institutions mentioned, not evidence of affiliation: " + r.institutions.map(v => v.name).join("; "));
  return lines.join("\n");
}
