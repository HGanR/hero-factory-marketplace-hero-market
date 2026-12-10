import "server-only";
export type VaultAction = "workspace:read" | "package:read" | "package:generate" | "package:review" | "client:lookup";
type VaultPrincipal = {kind:"human";userId:number;executiveAdminId:number|null} | {kind:"agent";agentId:string};
export function authorizeVault(principal:VaultPrincipal,action:VaultAction,ownerId:number):boolean {
  // Agent identities must eventually be issued by a trusted server-side delegation service.
  // Until that service exists, no agent receives independent vault access.
  if(principal.kind!=="human")return false;
  if(!Number.isSafeInteger(ownerId)||ownerId<=0)return false;
  if(principal.userId!==ownerId||principal.executiveAdminId!==ownerId)return false;
  return ["workspace:read","package:read","package:generate","package:review","client:lookup"].includes(action);
}
