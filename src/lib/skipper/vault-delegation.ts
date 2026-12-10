import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { authorizeVault } from "./privacy-vault-authorization";

type Grant={v:1;agent:"jarva";scope:"draft:generate";ownerId:number;workspaceId:string;assignmentId:string;exp:number;jti:string};
function secret(){
  const raw=process.env.SKIPPER_DELEGATION_KEY;
  if(!raw || !/^[A-Za-z0-9+/]{43}=$/.test(raw))throw new Error("Delegation unavailable");
  const key=Buffer.from(raw,"base64");
  if(key.length!==32||key.toString("base64")!==raw)throw new Error("Delegation unavailable");
  return key;
}
function sign(body:string){return createHmac("sha256",secret()).update("skipper-delegation-v1."+body).digest();}
export function issueJarvaGrant(input:{userId:number;executiveAdminId:number|null;workspaceId:string;assignmentId:string}){
  if(!authorizeVault({kind:"human",userId:input.userId,executiveAdminId:input.executiveAdminId},"package:generate",input.userId))throw new Error("Forbidden");
  const grant:Grant={v:1,agent:"jarva",scope:"draft:generate",ownerId:input.userId,workspaceId:input.workspaceId,assignmentId:input.assignmentId,exp:Date.now()+60000,jti:randomUUID()};
  const body=Buffer.from(JSON.stringify(grant)).toString("base64url");
  return body+"."+sign(body).toString("base64url");
}
export function verifyJarvaGrant(token:string,expected:{ownerId:number;workspaceId:string;assignmentId:string}):Grant{
  if(token.length>4096)throw new Error("Forbidden");
  const parts=token.split(".");
  if(parts.length!==2)throw new Error("Forbidden");
  const [body,signature]=parts;
  const actual=Buffer.from(signature,"base64url"),valid=sign(body);
  if(actual.length!==valid.length||!timingSafeEqual(actual,valid))throw new Error("Forbidden");
  const g=JSON.parse(Buffer.from(body,"base64url").toString("utf8"));
  if(g.v!==1||g.agent!=="jarva"||g.scope!=="draft:generate"||g.ownerId!==expected.ownerId||g.workspaceId!==expected.workspaceId||g.assignmentId!==expected.assignmentId||!Number.isSafeInteger(g.exp)||g.exp<=Date.now()||g.exp>Date.now()+60000||typeof g.jti!=="string")throw new Error("Forbidden");
  return g as Grant;
}
// No public issuance endpoint. Callers must independently verify workspace ownership
// and atomically consume jti before any delegated operation. Until then, agent access stays denied.
