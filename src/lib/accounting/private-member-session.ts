import { cookies } from "next/headers";
import { privateVaultOwner } from "./private-vault-owner";

export async function getFinancialMemberId(): Promise<number | null> {
  const store = await cookies();
  return privateVaultOwner(store.get("auth-token")?.value ?? "");
}
