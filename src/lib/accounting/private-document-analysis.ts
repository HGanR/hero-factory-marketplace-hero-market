/** Local inspection only. No network, persistence, or AI submission. */
function parseFinancialCsv(bytes: ArrayBuffer, visit?: (row: string[], index: number) => void) {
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
      visit?.(row, count - 1);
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

export function inspectFinancialCsv(bytes: ArrayBuffer) { return parseFinancialCsv(bytes); }
export type FinancialColumnMapping = { date: number; description: number; amount: number; header: boolean; positiveMeans: "inflow" | "outflow" };
export function normalizeFinancialCsv(bytes: ArrayBuffer, mapping: FinancialColumnMapping) {
  const indices = [mapping.date, mapping.description, mapping.amount];
  if (indices.some(i=>!Number.isInteger(i)||i<0||i>=256) || new Set(indices).size!==3 ||
      !["inflow","outflow"].includes(mapping.positiveMeans)) throw new Error("Invalid column mapping");
  const transactions: {row:number; date:string; description:string; cents:number; possibleDuplicate:boolean}[] = [];
  const rejected: {row:number; reason:string}[] = [];
  const seen = new Set<string>();
  parseFinancialCsv(bytes,(row,index)=>{
    if(index===0 && mapping.header) return;
    const date=row[mapping.date]?.trim(), description=row[mapping.description]?.trim(), amount=row[mapping.amount]?.trim();
    const reject=(reason:string)=>rejected.push({row:index+1,reason});
    if(!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {reject("Expected ISO date");return;}
    const d=new Date(date+"T00:00:00Z");
    if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==date) {reject("Invalid calendar date");return;}
    if(!description || description.length>4096 || !amount || !/^[+-]?\d{1,12}(?:\.\d{1,2})?$/.test(amount)) {reject("Invalid description or decimal amount");return;}
    const [whole,fraction=""]=amount.replace(/^[+-]/,"").split(".");
    const cents=(Number(whole)*100+Number(fraction.padEnd(2,"0")))*(amount.startsWith("-")?-1:1)*(mapping.positiveMeans==="inflow"?1:-1);
    if(!Number.isSafeInteger(cents)) {reject("Amount exceeds safe range");return;}
    const key=JSON.stringify([date,description,cents]);
    transactions.push({row:index+1,date,description,cents,possibleDuplicate:seen.has(key)});
    seen.add(key);
  });
  return {transactions,rejected};
}
