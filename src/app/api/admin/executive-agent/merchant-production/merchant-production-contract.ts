import { createHash } from "node:crypto";
export type Brief = {businessName:string;location:string;officialWebsite:string;objective:string;fidelity:"faithful-reconstruction"|"concept-redesign";identityConfirmed:true};
export type Job = {id:string;brief:Brief;state:"queued"|"claimed"|"imported"|"cancelled";workerId:string|null;localProjectId:string|null;requestHash:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hex=/^[0-9a-f]{32}$/;
export class MerchantError extends Error { readonly status:number; constructor(message:string,status=400){super(message);this.status=status;} }
function object(value:unknown, keys:string[]):Record<string,unknown>{
  if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).some(k=>!keys.includes(k)))throw new MerchantError("Invalid merchant request.");
  return value as Record<string,unknown>;
}
function field(value:unknown,max:number){if(typeof value!=="string"||!value.trim()||value.length>max||/[\x00-\x1f\x7f\uD800-\uDFFF]/u.test(value))throw new MerchantError("Complete the business brief.");return value.trim();}
function ident(v:unknown,pattern:RegExp){if(typeof v!=="string"||!pattern.test(v))throw new MerchantError("Invalid request identifier.");return v;}
export function brief(raw:unknown):Brief{
  const b=object(raw,["businessName","location","officialWebsite","objective","fidelity","identityConfirmed"]);
  const url=field(b.officialWebsite,2048);
  let u:URL;try{u=new URL(url);}catch{throw new MerchantError("Use the official HTTPS website.");}
  const rawHost=url.match(/^https:\/\/([^/?#]+)(?:[/?#]|$)/)?.[1]??"";
  if(!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?::443)?$/i.test(rawHost)||u.protocol!=="https:"||u.username||u.password||u.hash||u.port||/\s|\\/.test(url)||!/^https:\/\//.test(url)||!/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/.test(u.hostname)||/\.(local|localhost|internal|test|invalid|example)$/.test(u.hostname))throw new MerchantError("Use a public HTTPS website without credentials.");
  if(b.identityConfirmed!==true||!(b.fidelity==="faithful-reconstruction"||b.fidelity==="concept-redesign"))throw new MerchantError("Confirm the business identity and choose fidelity.");
  return {businessName:field(b.businessName,160),location:field(b.location,300),officialWebsite:url,objective:field(b.objective,2000),fidelity:b.fidelity,identityConfirmed:true};
}
export function hash(b:Brief){return createHash("sha256").update(JSON.stringify(b)).digest("hex");}
export interface Ports {
  get(id:string):Promise<Job|null>;
  create(id:string,b:Brief,hash:string):Promise<void>;
  claim(id:string,worker:string):Promise<boolean>;
  acknowledge(id:string,worker:string,project:string):Promise<boolean>;
  cancel(id:string):Promise<boolean>;
}
export async function operate(raw:unknown,p:Ports){
  const x=object(raw,["operation","requestId","brief","confirmed","workerId","localProjectId"]);
  const id=ident(x.requestId,uuid);
  if(x.operation==="submit"){
    if(Object.keys(x).length!==4||x.confirmed!==true)throw new MerchantError("Explicit private intake authorization required.");
    const b=brief(x.brief),h=hash(b);let row=await p.get(id);
    if(!row){try{await p.create(id,b,h);}catch{row=await p.get(id);if(!row)throw new MerchantError("Request not confirmed; retry with the same ID.",409);}row=await p.get(id);}
    if(!row||row.requestHash!==h)throw new MerchantError("Request ID already has a different brief.",409);
    return row;
  }
  const row=await p.get(id);if(!row)throw new MerchantError("Request unavailable to this administrator.",404);
  if(x.operation==="claim"&&Object.keys(x).length===3){
    const worker=ident(x.workerId,hex);
    if(row.workerId===worker&&(row.state==="claimed"||row.state==="imported"))return row;
    if(row.state!=="queued"||!await p.claim(id,worker))throw new MerchantError("Request already claimed or cancelled.",409);
    return p.get(id);
  }
  if(x.operation==="acknowledge"&&Object.keys(x).length===4){
    const worker=ident(x.workerId,hex),project=ident(x.localProjectId,hex);
    if(row.workerId===worker&&row.state==="imported"&&row.localProjectId===project)return row;
    if(row.state!=="claimed"||row.workerId!==worker||!await p.acknowledge(id,worker,project))throw new MerchantError("Claim changed; import not confirmed.",409);
    return p.get(id);
  }
  if(x.operation==="cancel"&&Object.keys(x).length===2){
    if(row.state==="cancelled")return row;
    if(row.state!=="queued"||!await p.cancel(id))throw new MerchantError("Only waiting requests can be cancelled here.",409);
    return p.get(id);
  }
  throw new MerchantError("Unsupported merchant operation.");
}
