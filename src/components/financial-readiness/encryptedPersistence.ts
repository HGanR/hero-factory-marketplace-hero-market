import { sealFinancialRecord, openFinancialRecord, type VaultEnvelope } from "../../lib/accounting/private-vault-crypto";
import type { FinancialReadinessState } from "./state";

const RECORD = "financial-readiness";
const PREFIX = "financial-readiness:encrypted:v1:";

export async function verifiedVaultOwner(): Promise<string> {
  const response = await fetch("/api/financial-readiness/vault-session", {
    credentials: "same-origin", cache: "no-store",
  });
  if (!response.ok) throw new Error("Vault authentication required");
  const result = await response.json();
  if (typeof result.owner !== "string" || !/^\d+$/.test(result.owner)) {
    throw new Error("Invalid vault identity");
  }
  return result.owner;
}

async function verifyOwner(owner: string) {
  if (await verifiedVaultOwner() !== owner) throw new Error("Vault identity changed");
}

function storageKey(owner: string) {
  if (!/^\d+$/.test(owner)) throw new Error("Invalid vault identity");
  return PREFIX + owner;
}

export async function hasEncryptedState(owner: string): Promise<boolean> {
  await verifyOwner(owner);
  return localStorage.getItem(storageKey(owner)) !== null;
}

export async function readEncryptedState(owner: string, passphrase: string): Promise<unknown | null> {
  await verifyOwner(owner);
  const raw = localStorage.getItem(storageKey(owner));
  if (raw === null) return null;
  const result = await openFinancialRecord(JSON.parse(raw) as VaultEnvelope, passphrase, owner, RECORD);
  await verifyOwner(owner);
  return result;
}

export async function writeEncryptedState(
  owner: string, passphrase: string, state: FinancialReadinessState,
  signal: AbortSignal, createOnly = false
): Promise<void> {
  if (signal.aborted) throw new Error("Vault locked");
  await verifyOwner(owner);
  const key = storageKey(owner);
  const previous = localStorage.getItem(key);
  if (createOnly && previous !== null) throw new Error("Vault already exists");
  const envelope = await sealFinancialRecord(state, passphrase, owner, RECORD);
  await verifyOwner(owner);
  if (signal.aborted) throw new Error("Vault locked");
  const commit = () => {
    if (signal.aborted) throw new Error("Vault locked");
    if (localStorage.getItem(key) !== previous) throw new Error("Vault record changed during save");
    localStorage.setItem(key, JSON.stringify(envelope));
  };
  // Web Locks serializes the compare-and-write across cooperating tabs.
  if (typeof navigator !== "undefined" && navigator.locks) {
    await navigator.locks.request(key, { signal }, async () => {
      await verifyOwner(owner);
      commit();
    });
  } else {
    commit();
  }
}
