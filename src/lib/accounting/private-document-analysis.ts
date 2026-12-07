/** Local inspection only. No network, persistence, or AI submission. */
export function inspectFinancialCsv(bytes: ArrayBuffer) {
  if (!bytes.byteLength || bytes.byteLength > 2 * 1024 * 1024) throw new Error("Unsupported CSV size");
  const source = new TextDecoder("utf-8", {fatal:true}).decode(bytes).replace(/^\uFEFF/, "");
  if (source.includes("\0")) throw new Error("Invalid CSV");
  let quoted = false, closed = false, field = "", row: string[] = [], count = 0, columns = 0, inconsistent = 0;
  function endField() {
    row.push(field); field = ""; closed = false;
    if (row.length > 256) throw new Error("Too many columns");
  }
  function endRow() {
    endField();
    if (row.some(v=>v.trim() !== "")) {
      if (!count) columns = row.length;
      else if (row.length !== columns) inconsistent++;
      if (++count > 50000) throw new Error("Too many rows");
    }
    row = [];
  }
  for (let i=0;i<source.length;i++) {
    const c=source[i];
    if (quoted) {
      if (c === '"') {
        if (source[i+1] === '"') { field += '"'; i++; }
        else { quoted=false; closed=true; }
      } else field+=c;
    } else if (c === ",") endField();
    else if (c === "\n" || c === "\r") { if(c==="\r" && source[i+1]==="\n") i++; endRow(); }
    else if (closed) throw new Error("Invalid quoted field");
    else if (c === '"') { if(field.length) throw new Error("Invalid quote"); quoted=true; }
    else field+=c;
    if(field.length > 65536) throw new Error("Field exceeds limit");
  }
  if(quoted) throw new Error("Unclosed quoted field");
  if(field.length || row.length || closed) endRow();
  if(!count) throw new Error("Empty CSV");
  return { nonemptyRows:count, columns, inconsistentRows:inconsistent };
}
