"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { financialReadinessReducer, initialFinancialReadinessState, type FinancialReadinessAction, type FinancialReadinessState } from "./state";
import { mergeWithDefaults } from "./persistence";
import { verifiedVaultOwner, readEncryptedState, writeEncryptedState } from "./encryptedPersistence";

type Ctx = { state: FinancialReadinessState; dispatch: React.Dispatch<FinancialReadinessAction> };
const FinancialReadinessContext = createContext<Ctx | null>(null);
const IDLE_MS = 15 * 60 * 1000;

export function FinancialReadinessProvider({ children }: { children: React.ReactNode }) {
  const [state, baseDispatch] = useReducer(financialReadinessReducer, initialFinancialReadinessState);
  const [unlocked, setUnlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [password, setPassword] = useState("");
  const session = useRef<{ owner: string; passphrase: string; controller: AbortController } | null>(null);
  const attempt = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const lastActivity = useRef(Date.now());
  const hydratedState = useRef<FinancialReadinessState | null>(null);
  const [dirty, setDirty] = useState(false);
  const latestState = useRef(state);
  useEffect(() => { latestState.current = state; }, [state]);
  const lock = useCallback(() => {
    attempt.current++;
    session.current?.controller.abort();
    session.current = null;
    hydratedState.current = null;
    setDirty(false);
    setPassword("");
    setBusy(false);
    setUnlocked(false);
    baseDispatch({ type: "reset" });
  }, []);
  useEffect(() => () => {
    attempt.current++;
    session.current?.controller.abort();
    session.current = null;
  }, []);
  async function unlock(event: React.FormEvent) {
    event.preventDefault();
    if (busy || password.length < 12) return;
    const generation = ++attempt.current;
    const passphrase = password;
    setPassword("");
    setBusy(true);
    setError("");
    try {
      await queue.current;
      const owner = await verifiedVaultOwner();
      const loaded = await readEncryptedState(owner, passphrase);
      if (generation !== attempt.current) return;
      if (loaded !== null && (typeof loaded !== "object" || Array.isArray(loaded))) throw new Error("Invalid record");
      const next = loaded === null ? initialFinancialReadinessState : mergeWithDefaults(loaded as Partial<FinancialReadinessState>);
      session.current = { owner, passphrase, controller: new AbortController() };
      lastActivity.current = Date.now();
      hydratedState.current = next;
      baseDispatch({ type: "hydrate", payload: next });
      setUnlocked(true);
    } catch {
      if (generation === attempt.current) setError("Unable to unlock vault. Check your session and passphrase.");
    } finally {
      if (generation === attempt.current) setBusy(false);
    }
  }
  useEffect(() => {
    if (!unlocked) return;
    const activity = () => { if (Date.now() - lastActivity.current >= IDLE_MS) lock(); else lastActivity.current = Date.now(); };
    const check = async () => {
      const current = session.current;
      if (!current) return;
      if (Date.now() - lastActivity.current >= IDLE_MS) { lock(); return; }
      try {
        const owner = await verifiedVaultOwner();
        if (session.current === current && owner !== current.owner) lock();
      } catch { if (session.current === current) lock(); }
    };
    const storageChanged = (event: StorageEvent) => {
      const current = session.current;
      if (current && (event.key === null || event.key === "financial-readiness:encrypted:v1:" + current.owner)) {
        setError("Vault changed in another tab. Unlock again to load the latest saved record. Unsaved changes in this tab may have been discarded.");
        lock();
      }
    };
    window.addEventListener("storage", storageChanged);
    window.addEventListener("pointerdown", activity);
    window.addEventListener("keydown", activity);
    window.addEventListener("focus", check);
    const timer = window.setInterval(check, 15000);
    return () => {
      window.removeEventListener("storage", storageChanged);
      window.removeEventListener("pointerdown", activity);
      window.removeEventListener("keydown", activity);
      window.removeEventListener("focus", check);
      window.clearInterval(timer);
    };
  }, [unlocked, lock]);
  useEffect(() => {
    const current = session.current;
    if (!unlocked || !current) return;
    if (hydratedState.current === state) return;
    setDirty(true);
    const timer = window.setTimeout(() => {
      queue.current = queue.current.then(async () => {
        if (current.controller.signal.aborted) return;
        await writeEncryptedState(current.owner, current.passphrase, state, current.controller.signal);
        if (session.current === current) {
          hydratedState.current = state;
          if (latestState.current === state) setDirty(false);
        }
      }).catch(() => {
        if (session.current === current) {
          setError("Vault save failed. Previously saved records were retained.");
          lock();
        }
      });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [state, unlocked, lock]);
  useEffect(() => {
    if (!unlocked || !dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unlocked, dirty]);
  const dispatch = useCallback((action: FinancialReadinessAction) => {
    if (session.current) baseDispatch(action);
  }, []);
  const value = useMemo(() => ({ state, dispatch }), [state, dispatch]);
  return unlocked ? (
    <FinancialReadinessContext.Provider value={value}>
      <p role="status" aria-live="polite">{dirty ? "Financial changes pending save" : "No pending financial changes"}</p>
      <button type="button" onClick={() => { if (hydratedState.current === state || window.confirm("Unsaved financial changes may be lost. Lock anyway?")) lock(); }} className="rounded border px-3 py-2">Lock financial vault</button>
      {children}
    </FinancialReadinessContext.Provider>
  ) : (
    <div className="flex min-h-screen items-start justify-center px-4 pb-12 pt-[27vh]">
      <form onSubmit={unlock} className="relative w-full max-w-[540px] rounded-[30px] border-2 border-cyan-200/90 bg-[#061630]/85 px-7 pb-8 pt-16 text-white shadow-[0_0_12px_#67e8f9,0_0_36px_#0891b2,12px_0_45px_#a855f7,inset_0_0_32px_#164e63] backdrop-blur-md sm:px-12">
        <div aria-hidden="true" className="pointer-events-none absolute inset-[9px] rounded-[21px] border border-cyan-300/60 shadow-[inset_0_0_12px_#22d3ee55]" />
        <div aria-hidden="true" className="pointer-events-none absolute -top-10 left-1/2 -translate-x-1/2 drop-shadow-[0_0_12px_#22d3ee]">
          <svg width="92" height="100" viewBox="0 0 92 100" fill="none"><path d="M46 4 85 20V46C85 70 67 86 46 96 25 86 7 70 7 46V20Z" fill="#082b50" stroke="#a5f3fc" strokeWidth="3"/><path d="M46 13 77 26V46C77 64 64 78 46 87 28 78 15 64 15 46V26Z" stroke="#22d3ee" strokeWidth="2"/><rect x="32" y="43" width="28" height="25" rx="4" fill="#67e8f9"/><path d="M38 43V35a8 8 0 0 1 16 0v8" stroke="#a5f3fc" strokeWidth="4"/><circle cx="46" cy="53" r="3" fill="#082b50"/><path d="M46 55v7" stroke="#082b50" strokeWidth="3"/></svg>
        </div>
        <h2 className="mb-3 text-center text-2xl font-semibold tracking-tight sm:text-3xl">Private Financial Vault</h2>
        <p className="mb-5 text-sm leading-relaxed text-slate-100 sm:text-base">Use your vault passphrase (at least 12 characters). Records are encrypted on this device. Keep your passphrase safe; it cannot be recovered here.</p>
        <label className="relative block text-sm font-medium">Vault passphrase
          <input type="password" autoComplete="off" value={password} onChange={e => setPassword(e.target.value)} minLength={12} required className="mt-2 block w-full rounded-xl border border-cyan-300/90 bg-[#06132c]/90 px-4 py-3 text-white shadow-[inset_0_0_12px_#0891b255,0_0_8px_#22d3ee66] outline-none focus:ring-2 focus:ring-cyan-200" />
        </label>
        {error && <p role="alert" className="mt-3 text-sm text-rose-200">{error}</p>}
        <button type="submit" disabled={busy || password.length < 12} className="relative mx-auto mt-6 flex min-w-[210px] items-center justify-center gap-2 rounded-xl border-2 border-cyan-200 bg-gradient-to-b from-[#164e83] to-[#082447] px-6 py-3 font-semibold shadow-[0_0_15px_#22d3ee,inset_0_0_12px_#38bdf866] transition hover:brightness-125 focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:opacity-70">{busy ? "Unlocking…" : "Unlock Vault"}</button>
      </form>
    </div>
  );
}

export function useFinancialReadiness() {
  const ctx = useContext(FinancialReadinessContext);
  if (!ctx) throw new Error("useFinancialReadiness must be used within FinancialReadinessProvider");
  return ctx;
}
export function useFinancialReadinessOptional() {
  return useContext(FinancialReadinessContext);
}
