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
    <form onSubmit={unlock} className="mx-auto max-w-md space-y-4 rounded border p-6">
      <h2 className="text-xl font-semibold">Private financial vault</h2>
      <p>Use your vault passphrase (at least 12 characters). Records are encrypted on this device. Keep your passphrase safe; it cannot be recovered here.</p>
      <label className="block">Vault passphrase
        <input type="password" autoComplete="off" value={password} onChange={e => setPassword(e.target.value)} minLength={12} required className="block w-full rounded border p-2" />
      </label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={busy || password.length < 12} className="rounded border px-4 py-2">{busy ? "Unlocking…" : "Unlock vault"}</button>
    </form>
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
