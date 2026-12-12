"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { financialReadinessReducer, initialFinancialReadinessState, type FinancialReadinessAction, type FinancialReadinessState } from "./state";
import { mergeWithDefaults } from "./persistence";
import { verifiedVaultOwner, hasEncryptedState, readEncryptedState, writeEncryptedState } from "./encryptedPersistence";

import { createVaultLedgerSession, type VaultLedgerSession } from "@/lib/accounting/vault-ledger-session";

type Ctx = { ledger: VaultLedgerSession | null; state: FinancialReadinessState; dispatch: React.Dispatch<FinancialReadinessAction> };
const FinancialReadinessContext = createContext<Ctx | null>(null);
const IDLE_MS = 15 * 60 * 1000;

export function FinancialReadinessProvider({ children }: { children: React.ReactNode }) {
  const [state, baseDispatch] = useReducer(financialReadinessReducer, initialFinancialReadinessState);
  const [unlocked, setUnlocked] = useState(false);
  const [ledger,setLedger]=useState<VaultLedgerSession|null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [mode, setMode] = useState<"checking" | "create" | "unlock" | "unavailable">("checking");
  const [retry, setRetry] = useState(0);
  const [identifier, setIdentifier] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const expectedOwner = useRef<string | null>(null);
  const initialization = useRef<AbortController | null>(null);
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
    initialization.current?.abort();
    setConfirmation("");
    session.current?.controller.abort();
    session.current = null;
    hydratedState.current = null;
    setDirty(false);
    setPassword("");
    setBusy(false);
    setLedger(null);
    setUnlocked(false);
    baseDispatch({ type: "reset" });
  }, []);
  useEffect(() => () => {
    attempt.current++;
    session.current?.controller.abort();
    session.current = null;
  }, []);
  useEffect(() => {
    if (unlocked) return;
    let active = true;
    expectedOwner.current = null;
    setMode("checking");
    (async () => {
      const owner = await verifiedVaultOwner();
      const exists = await hasEncryptedState(owner);
      if (active) { expectedOwner.current = owner; setMode(exists ? "unlock" : "create"); }
    })().catch(() => { if (active) setMode("unavailable"); });
    return () => { active = false; initialization.current?.abort(); };
  }, [unlocked, retry]);
  async function signIn() {
    if (loginBusy || !identifier.trim() || !loginPassword) return;
    setLoginBusy(true);
    setError("");
    try {
      const response = await fetch("/api/marketplace/login", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: identifier.trim(), password: loginPassword }),
      });
      if (!response.ok) {
        setError(response.status === 401 || response.status === 404 ? "Member login rejected (check your member credentials)." : response.status === 403 ? "Member account access is not authorized." : response.status >= 500 ? "Member login service unavailable (server error)." : "Member login request failed (HTTP " + response.status + ").");
        return;
      }
      try { await verifiedVaultOwner(); } catch {
        setError("Login returned success, but the private vault could not verify the member session. Contact support; do not change your password.");
        return;
      }
      setIdentifier("");
      setRetry(n => n + 1);
    } catch {
      setError("Unable to reach the member login service. Retry the connection.");
    } finally {
      setLoginPassword("");
      setLoginBusy(false);
    }
  }
  async function unlock(event: React.FormEvent) {
    event.preventDefault();
    if (mode === "unavailable") { await signIn(); return; }
    if (busy || password.length < 12 || (mode !== "create" && mode !== "unlock")) return;
    if (mode === "create" && password !== confirmation) { setError("Passphrases must match."); return; }
    const creating = mode === "create";
    const controller = new AbortController();
    initialization.current = controller;
    const generation = ++attempt.current;
    const passphrase = password;
    setPassword("");
    setConfirmation("");
    setBusy(true);
    setError("");
    try {
      await queue.current;
      const owner = await verifiedVaultOwner();
      if (owner !== expectedOwner.current) throw new Error("Vault identity changed");
      const loaded = await readEncryptedState(owner, passphrase);
      if (creating !== (loaded === null)) throw new Error("Vault state changed");
      if (generation !== attempt.current) return;
      if (loaded !== null && (typeof loaded !== "object" || Array.isArray(loaded))) throw new Error("Invalid record");
      const next = loaded === null ? initialFinancialReadinessState : mergeWithDefaults(loaded as Partial<FinancialReadinessState>);
      if (creating) await writeEncryptedState(owner, passphrase, next, controller.signal, true);
      if (generation !== attempt.current || controller.signal.aborted) return;
      session.current = { owner, passphrase, controller: new AbortController() };
      const activeSession=session.current;
      void createVaultLedgerSession(owner,passphrase,activeSession.controller.signal).then(bridge=>{if(session.current===activeSession&&!activeSession.controller.signal.aborted)setLedger(bridge);}).catch(()=>{if(session.current===activeSession)setLedger(null);});
      lastActivity.current = Date.now();
      hydratedState.current = next;
      baseDispatch({ type: "hydrate", payload: next });
      setUnlocked(true);
    } catch {
      if (generation === attempt.current) { setError(creating ? "Unable to create vault. Check your login and try again. Existing records are not overwritten." : "Unable to unlock vault. Check your login and passphrase."); setRetry(n => n + 1); }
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
  const value = useMemo(() => ({ state, dispatch, ledger }), [state, dispatch, ledger]);
  return unlocked ? (
    <FinancialReadinessContext.Provider value={value}>
      <div className="min-h-screen bg-[#050d20]/55 px-3 py-6 sm:px-6">
        <div className="mx-auto max-w-7xl">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-cyan-400/60 bg-[#09172b]/95 px-5 py-4 shadow-[0_0_14px_#22d3ee44]">
            <p role="status" aria-live="polite" className="text-sm text-cyan-100">{dirty ? "Financial changes pending save" : "No pending financial changes"}</p>
      <button type="button" onClick={() => { if (hydratedState.current === state || window.confirm("Unsaved financial changes may be lost. Lock anyway?")) lock(); }} className="rounded-xl border border-cyan-300 bg-[#102e49] px-4 py-2 text-cyan-100 hover:bg-[#17466a]">Lock financial vault</button>
          </div>
          <div className="mt-4 rounded-2xl bg-[#09172b]/95 [&:has(.financial-holo-hub)]:bg-transparent">{children}</div>
        </div>
      </div>
    </FinancialReadinessContext.Provider>
  ) : (
    <div className="flex min-h-screen items-start justify-center px-4 pb-12 pt-[27vh]">
      <form onSubmit={unlock} className="relative w-full max-w-[680px] lg:translate-x-[3.6vw] rounded-[38px] border-[3px] border-cyan-100 bg-gradient-to-br from-[#073563]/65 via-[#07132e]/75 to-[#29134e]/65 px-8 pb-10 pt-20 text-white shadow-[0_0_6px_#fff,0_0_18px_#22d3ee,0_0_44px_#0284c7,15px_0_40px_#d946ef,inset_0_0_35px_#38bdf855] backdrop-blur-sm sm:px-14">
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 680 460" preserveAspectRatio="none" fill="none"><defs><linearGradient id="vault-edge" x1="0" y1="0" x2="1" y2="0"><stop stopColor="#67e8f9"/><stop offset=".55" stopColor="#e0faff"/><stop offset="1" stopColor="#e879f9"/></linearGradient></defs><path d="M44 18 H636 L662 44 V416 L636 442 H44 L18 416 V44 Z" stroke="url(#vault-edge)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" style={{filter:"drop-shadow(0 0 6px #22d3ee)"}}/><path d="M52 10 H172 L188 18 M492 18 L508 10 H628 M52 450 H172 L188 442 M492 442 L508 450 H628" stroke="#67e8f9" strokeWidth="2" opacity=".8"/><path d="M24 105 V355 M656 105 V355" stroke="#a5f3fc" strokeWidth="3" opacity=".6"/></svg>
        <div aria-hidden="true" className="pointer-events-none absolute -top-10 left-1/2 -translate-x-1/2 drop-shadow-[0_0_12px_#22d3ee]">
          <svg width="116" height="126" viewBox="0 0 92 100" fill="none"><path d="M46 4 85 20V46C85 70 67 86 46 96 25 86 7 70 7 46V20Z" fill="#082b50" fillOpacity=".85" stroke="#e0faff" strokeWidth="3"/><path d="M46 13 77 26V46C77 64 64 78 46 87 28 78 15 64 15 46V26Z" stroke="#22d3ee" strokeWidth="2"/><rect x="32" y="43" width="28" height="25" rx="4" fill="#67e8f9"/><path d="M38 43V35a8 8 0 0 1 16 0v8" stroke="#a5f3fc" strokeWidth="4"/><circle cx="46" cy="53" r="3" fill="#082b50"/><path d="M46 55v7" stroke="#082b50" strokeWidth="3"/></svg>
        </div>
        <h2 className="mb-3 text-center text-2xl font-semibold tracking-tight sm:text-3xl">Private Financial Vault</h2>
        <p className="mb-5 text-sm leading-relaxed text-slate-100 sm:text-base">{mode === "create" ? "Create a unique vault passphrase of at least 12 characters and confirm it below." : mode === "unlock" ? "Enter your existing vault passphrase (at least 12 characters)." : mode === "checking" ? "Checking your vault and website session…" : "Unable to verify your website login or local vault storage. Sign in to the website and retry."} Records are encrypted in this browser. Keep your passphrase safe; it cannot be recovered here.</p>
        {mode === "unavailable" ? <div className="relative space-y-3"><label className="block text-sm">Member email or username<input autoComplete="username" value={identifier} onChange={e => setIdentifier(e.target.value)} disabled={loginBusy} className="mt-1 block w-full rounded-xl border border-cyan-200 bg-[#06132c]/90 px-4 py-3 text-white" /></label><label className="block text-sm">Website password<input type="password" autoComplete="current-password" value={loginPassword} onChange={e => setLoginPassword(e.target.value)} disabled={loginBusy} className="mt-1 block w-full rounded-xl border border-cyan-200 bg-[#06132c]/90 px-4 py-3 text-white" /></label><button type="submit" disabled={loginBusy || !identifier.trim() || !loginPassword} className="w-full rounded-xl border border-cyan-200 bg-[#164e83] px-4 py-3 font-semibold disabled:opacity-50">{loginBusy ? "Signing in…" : "Sign in to website"}</button></div> : mode !== "checking" && <label className="relative block text-sm font-medium">Vault passphrase
          <input type="password" autoComplete={mode === "create" ? "new-password" : "current-password"} disabled={busy || mode === "checking" || mode === "unavailable"} value={password} onChange={e => setPassword(e.target.value)} minLength={12} required className="mt-2 block w-full rounded-2xl border border-cyan-200/90 bg-[#06132c]/90 px-4 py-3 text-white shadow-[inset_0_0_12px_#0891b255,0_0_8px_#22d3ee66] outline-none focus:ring-2 focus:ring-cyan-200" />
        </label>}
        {mode === "create" && <label className="relative mt-4 block text-sm font-medium">Confirm vault passphrase<input type="password" autoComplete="new-password" required minLength={12} value={confirmation} onChange={e => setConfirmation(e.target.value)} disabled={busy} className="mt-2 block w-full rounded-2xl border border-cyan-200/90 bg-[#06132c]/90 px-4 py-3 text-white outline-none focus:ring-2 focus:ring-cyan-200" /></label>}
        {mode === "unavailable" && <button type="button" onClick={() => setRetry(n => n + 1)} className="mt-4 underline">Retry session check</button>}
        {error && <p role="alert" className="mt-3 text-sm text-rose-200">{error}</p>}
        {(mode === "create" || mode === "unlock") && <button type="submit" disabled={busy || password.length < 12 || (mode !== "create" && mode !== "unlock") || (mode === "create" && password !== confirmation)} className="relative mx-auto mt-6 flex min-w-[250px] items-center justify-center gap-2 rounded-[22px] border-2 border-cyan-100 bg-gradient-to-b from-[#164e83] to-[#082447] px-6 py-3 font-semibold shadow-[0_0_5px_#fff,0_0_18px_#22d3ee,inset_0_0_16px_#38bdf899] transition hover:brightness-125 focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:opacity-70"><svg aria-hidden="true" width="20" height="24" viewBox="0 0 20 24" fill="none"><rect x="2" y="10" width="16" height="12" rx="3" fill="#a5f3fc"/><path d="M5 10V6a5 5 0 0 1 10 0v4" stroke="#a5f3fc" strokeWidth="2"/><path d="M10 14v4" stroke="#082447" strokeWidth="2"/></svg>{busy ? "Please wait…" : mode === "create" ? "Create Vault" : "Unlock Vault"}</button>}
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
