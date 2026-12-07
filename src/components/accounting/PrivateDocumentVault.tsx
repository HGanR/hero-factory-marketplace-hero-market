"use client";
import { useEffect, useRef, useState } from "react";
import { savePrivateDocument, listPrivateDocuments, readPrivateDocument, deletePrivateDocument, exportPrivateDocument, restorePrivateDocument, type DocumentMetadata } from "@/lib/accounting/private-document-store";
import { encodeDocumentBackup, decodeDocumentBackup } from "@/lib/accounting/private-document-backup";
import { saveReviewedSnapshot, readReviewedSnapshot } from "@/lib/accounting/private-reviewed-ledger";
import { PrivateTransactionReview } from "./PrivateTransactionReview";
type Session = { owner: string; passphrase: string; controller: AbortController };
export function PrivateDocumentVault() {
  const session = useRef<Session | null>(null);
  const pending = useRef<AbortController | null>(null);
  const [pass, setPass] = useState("");
  const [unlocked, setUnlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [docs, setDocs] = useState<Array<{id: string; metadata: DocumentMetadata | null}>>([]);
  const [reviewId, setReviewId] = useState<string | null>(null);
  function lock() {
    setReviewId(null);
    pending.current?.abort(); pending.current = null;
    session.current?.controller.abort(); session.current = null;
    setPass(""); setDocs([]); setUnlocked(false); setBusy(false); setMessage("");
  }
  useEffect(() => () => { pending.current?.abort(); session.current?.controller.abort(); session.current = null; }, []);
  useEffect(() => {
    if (!unlocked) return;
    let timer: ReturnType<typeof setTimeout>;
    const activity = () => { clearTimeout(timer); timer = setTimeout(lock, 15 * 60 * 1000); };
    const check = async () => {
      const current = session.current;
      if (!current) return;
      try {
        const r = await fetch("/api/financial-readiness/vault-session", {cache:"no-store", credentials:"same-origin", signal:current.controller.signal});
        if (!r.ok || (await r.json()).owner !== current.owner) throw new Error();
      } catch { if (session.current === current) lock(); }
    };
    activity();
    const interval = setInterval(check, 15000);
    window.addEventListener("pointerdown", activity); window.addEventListener("keydown", activity); window.addEventListener("focus", check);
    return () => { clearTimeout(timer); clearInterval(interval); window.removeEventListener("pointerdown", activity); window.removeEventListener("keydown", activity); window.removeEventListener("focus", check); };
  }, [unlocked]);
  async function unlock() {
    if (busy || pass.length < 12) return;
    const controller = new AbortController(); pending.current = controller;
    setBusy(true); setMessage("");
    try {
      const r = await fetch("/api/financial-readiness/vault-session", {cache:"no-store", credentials:"same-origin", signal:controller.signal});
      if (!r.ok) throw new Error();
      const {owner} = await r.json();
      if (typeof owner !== "string" || !/^\d+$/.test(owner)) throw new Error();
      const rows = await listPrivateDocuments(owner, pass, controller.signal);
      controller.signal.throwIfAborted();
      session.current = {owner, passphrase:pass, controller};
      setDocs(rows); setUnlocked(true);
    } catch { if (!controller.signal.aborted) setMessage("Unable to unlock private documents."); }
    finally { if (pending.current === controller) { pending.current = null; setPass(""); setBusy(false); } }
  }
  async function importFile(file: File) {
    const current = session.current;
    if (!current || busy) return;
    setBusy(true); setMessage("");
    let bytes: ArrayBuffer | undefined;
    try {
      if (!file.size || file.size > 25 * 1024 * 1024) throw new Error();
      bytes = await file.arrayBuffer();
      await savePrivateDocument(current.owner, current.passphrase, bytes, current.controller.signal, {name:file.name, mimeType:file.type});
      const rows = await listPrivateDocuments(current.owner, current.passphrase, current.controller.signal);
      if (session.current === current) { setDocs(rows); setMessage("Encrypted document saved on this device."); }
    } catch { if (session.current === current) setMessage("Unable to confirm document import. Check the catalog before retrying."); }
    finally { if (bytes) new Uint8Array(bytes).fill(0); if (session.current === current) setBusy(false); }
  }
  async function manage(action: "download" | "delete" | "backup" | "restore", id?: string, file?: File) {
    const current = session.current;
    if (!current || busy || reviewId) return;
    if (action === "delete" && !window.confirm("Delete this local encrypted document? Existing backups will not be deleted.")) return;
    if (action === "download" && !window.confirm("Download an unencrypted copy? Keep it in a secure location.")) return;
    setBusy(true); setMessage("");
    const {owner, passphrase, controller} = current;
    const signal = controller.signal;
    let bytes: ArrayBuffer | undefined;
    try {
      if (action === "restore" && file) {
        await restorePrivateDocument(owner, await decodeDocumentBackup(file), passphrase, signal);
      } else if (action === "delete" && id) {
        await deletePrivateDocument(owner, id, passphrase, signal);
      } else if (id && (action === "download" || action === "backup")) {
        let blob: Blob;
        let name: string;
        if (action === "backup") {
          blob = encodeDocumentBackup(await exportPrivateDocument(owner, id, passphrase, signal));
          name = id + ".troobak";
        } else {
          bytes = await readPrivateDocument(owner, id, passphrase, signal);
          blob = new Blob([bytes], {type:"application/octet-stream"});
          name = (docs.find(d=>d.id===id)?.metadata?.name || "document").replace(/[\\/:*?"<>|]/g, "_");
        }
        signal.throwIfAborted();
        if (session.current !== current) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = name;
        try { document.body.appendChild(a); a.click(); } finally { a.remove(); setTimeout(()=>URL.revokeObjectURL(url), 1000); }
      }
      const rows = await listPrivateDocuments(owner, passphrase, signal);
      if (session.current === current) { setDocs(rows); setMessage("Document operation completed."); }
    } catch { if (session.current === current) setMessage("Unable to confirm operation. Check the catalog before retrying."); }
    finally { if (bytes) new Uint8Array(bytes).fill(0); if (session.current === current) setBusy(false); }
  }
  return <section className="rounded-xl border border-cyan-800 p-4 space-y-3">
    <h3 className="font-semibold">Private accounting vault</h3>
    <p className="text-sm">Documents stay encrypted in this browser. Keep original copies. Use one consistent vault passphrase; no password recovery is available.</p>
    {!unlocked ? <form onSubmit={e => {e.preventDefault(); void unlock();}}>
      <label>Vault passphrase <input type="password" autoComplete="off" value={pass} onChange={e=>setPass(e.target.value)} minLength={12} required disabled={busy}/></label>
      <button type="submit" disabled={busy || pass.length < 12}>Unlock</button>
    </form> : <>
      <button type="button" onClick={lock}>Lock vault</button>
      <label>Import private document <input type="file" disabled={busy || !!reviewId} onChange={e=>{const file=e.target.files?.[0]; e.target.value=""; if(file) void importFile(file);}}/></label>
      <label>Restore encrypted backup <input type="file" accept=".troobak" disabled={busy || !!reviewId} onChange={e=>{const file=e.target.files?.[0]; e.target.value=""; if(file) void manage("restore", undefined, file);}}/></label>
      <ul>{docs.map(d=><li key={d.id} className="flex flex-wrap gap-3 items-center"><span>{d.metadata?.name ?? "Encrypted document"}</span>
        <button type="button" disabled={busy || !!reviewId} onClick={()=>setReviewId(d.id)}>Review CSV locally</button>
        <button type="button" disabled={busy || !!reviewId} onClick={()=>void manage("download",d.id)}>Download copy</button>
        <button type="button" disabled={busy || !!reviewId} onClick={()=>void manage("backup",d.id)}>Encrypted backup</button>
        <button type="button" disabled={busy || !!reviewId} onClick={()=>void manage("delete",d.id)}>Delete</button>
      </li>)}</ul>
      {reviewId && session.current && <div key={reviewId}>
        <button type="button" onClick={()=>{if(window.confirm("Close and discard temporary transaction review?"))setReviewId(null);}}>Close review</button>
        <PrivateTransactionReview owner={session.current.owner} documentId={reviewId} save={async snapshot=>{
          const current=session.current;
          if(!current||current.controller.signal.aborted||snapshot.statement.scope.owner!==current.owner||snapshot.statement.scope.documentId!==reviewId)throw new Error("Scope mismatch");
          return saveReviewedSnapshot(current.owner,current.passphrase,snapshot,current.controller.signal);
        }} restore={async id=>{
          const current=session.current;
          if(!current||current.controller.signal.aborted)throw new Error("Vault locked");
          const snapshot=await readReviewedSnapshot(current.owner,current.passphrase,id,current.controller.signal);
          if(snapshot.statement.scope.documentId!==reviewId)throw new Error("Scope mismatch");
          return snapshot;
        }} signal={session.current.controller.signal} read={async()=>{
          const current=session.current;
          if(!current || current.controller.signal.aborted)throw new Error("Vault locked");
          return readPrivateDocument(current.owner,reviewId,current.passphrase,current.controller.signal);
        }}/>
      </div>}
    </>}
    <p role="status">{message}</p>
  </section>;
}
