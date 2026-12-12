import type { SourceTransaction } from "./entity-allocations";

function parseCsv(input: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], field = "", quoted = false, closed = false;
  const endField = () => { row.push(field); field = ""; closed = false; };
  const endRow = () => { endField(); rows.push(row); row = []; };
  const text = input.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') { quoted = false; closed = true; }
      else field += c;
    } else if (c === ",") endField();
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; endRow(); }
    else if (closed) throw new Error("Unexpected text after quoted field");
    else if (c === '"') { if (field) throw new Error("Invalid quote"); quoted = true; }
    else field += c;
  }
  if (quoted) throw new Error("Unclosed quoted field");
  if (field || row.length || closed) endRow();
  return rows;
}
function cents(raw: string): number {
  const value = raw.trim();
  if (!/^[-+]?\d+(\.\d{1,2})?$/.test(value)) throw new Error("Unrecognized amount");
  const [whole, fraction = ""] = value.replace(/^[-+]/, "").split(".");
  const n = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(n) || n === 0) throw new Error("Invalid amount");
  return value.startsWith("-") ? -n : n;
}
export function extractStatementCsv(input: string, source: { documentId: string; accountId: string; currency: string }, mapping: { date: string; description: string; amount: string; positiveMeans: "deposit" | "withdrawal" }) {
  const [header, ...rows] = parseCsv(input);
  if (!header || !source.documentId || !source.accountId || !source.currency) throw new Error("Missing source metadata");
  const index = (name: string) => { const matches = header.map((v, i) => v.trim() === name ? i : -1).filter(i => i >= 0); if (matches.length !== 1) throw new Error("Missing or ambiguous column: " + name); return matches[0]; };
  const d = index(mapping.date), t = index(mapping.description), a = index(mapping.amount);
  if (new Set([d,t,a]).size !== 3) throw new Error("Columns must be distinct");
  const records: SourceTransaction[] = [], review: { row: number; reason: string }[] = [];
  rows.forEach((row, i) => {
    if (row.every(v => !v.trim())) return;
    try {
      if (row.length !== header.length) throw new Error("Column count mismatch");
      const date = row[d].trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date) throw new Error("Date requires explicit ISO normalization");
      const amount = cents(row[a]);
      const direction = amount > 0 ? mapping.positiveMeans : mapping.positiveMeans === "deposit" ? "withdrawal" : "deposit";
      records.push({ id: source.documentId + ":" + (i+2), sourceDocumentId: source.documentId, sourceRow: String(i+2), accountId: source.accountId, currency: source.currency, date, description: row[t], direction, amountCents: Math.abs(amount) });
    } catch (e) { review.push({ row: i+2, reason: e instanceof Error ? e.message : "Invalid row" }); }
  });
  return { records, review };
}
