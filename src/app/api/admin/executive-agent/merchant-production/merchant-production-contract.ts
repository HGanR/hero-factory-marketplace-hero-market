import { createHash } from "node:crypto";
export type Brief = {businessName:string;location:string;officialWebsite:string;objective:string;fidelity:"faithful-reconstruction"|"concept-redesign";identityConfirmed:true};
export type CivilBrief={kind:"civil-concept";cityName:string;buildings:{name:string;floors:1|2;width?:number;depth?:number}[];glass:"clear"|"blue-tinted"|"frosted"|"reflective"|"bronze-tinted";neon:boolean;referenceImage?:string};
export type ProductionBrief=Brief|CivilBrief;
export type CivilProgress={state:"queued"|"running"|"cancelling"|"ready-for-review"|"failed"|"cancelled"|"interrupted";completed:number;total:number};
export type Job = {id:string;brief:ProductionBrief;state:"queued"|"claimed"|"imported"|"cancelled";workerId:string|null;localProjectId:string|null;requestHash:string;progress?:CivilProgress|null};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hex=/^[0-9a-f]{32}$/;
export class MerchantError extends Error { readonly status:number; constructor(message:string,status=400){super(message);this.status=status;} }
function object(value:unknown, keys:string[]):Record<string,unknown>{
  if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).some(k=>!keys.includes(k)))throw new MerchantError("Invalid merchant request.");
  return value as Record<string,unknown>;
}
function field(value:unknown,max:number){if(typeof value!=="string"||!value.trim()||value.length>max||/[\x00-\x1f\x7f\uD800-\uDFFF]/u.test(value))throw new MerchantError("Complete the business brief.");return value.trim();}
function ident(v:unknown,pattern:RegExp){if(typeof v!=="string"||!pattern.test(v))throw new MerchantError("Invalid request identifier.");return v;}
export function civilBrief(raw:unknown):CivilBrief{
 const b=object(raw,["kind","cityName","buildings","glass","neon","referenceImage"]);
 const valid=(v:unknown,max:number):v is string=>typeof v==="string"&&v===v.trim()&&v.length>=1&&v.length<=max&&/^[A-Za-z0-9][A-Za-z0-9 &-]*$/.test(v);
 if(b.kind!=="civil-concept"||!valid(b.cityName,60)||!Array.isArray(b.buildings)||b.buildings.length<1||b.buildings.length>8||typeof b.neon!=="boolean"||typeof b.glass!=="string"||!["clear","blue-tinted","frosted","reflective","bronze-tinted"].includes(b.glass))throw new MerchantError("Complete the bounded civil concept brief.");
 const seen=new Set<string>();
 const buildings=b.buildings.map(raw=>{const item=object(raw,["name","floors","width","depth"]);if(!valid(item.name,26)||(item.floors!==1&&item.floors!==2)||seen.has(item.name.toLowerCase()))throw new MerchantError("Choose unique building signs (26 characters maximum) and one or two floors.");seen.add(item.name.toLowerCase());const dim=(v:unknown):v is number=>typeof v==="number"&&Number.isInteger(v)&&v>=12&&v<=60;
 if("width" in item||"depth" in item){if(!dim(item.width)||!dim(item.depth))throw new MerchantError("Width and depth must both be whole metres from 12 to 60.");return {name:item.name,floors:item.floors as 1|2,width:item.width,depth:item.depth};}
 return {name:item.name,floors:item.floors as 1|2};});
 let referenceImage:string|undefined;
 if("referenceImage" in b){
  const v=b.referenceImage;
  if(typeof v!=="string"||v.length<4||v.length>48000||v.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(v))throw new MerchantError("Use a bounded JPEG reference.");
  const bytes=Buffer.from(v,"base64");
  if(bytes.toString("base64")!==v||bytes.subarray(0,3).toString("hex")!=="ffd8ff"||bytes.subarray(-2).toString("hex")!=="ffd9")throw new MerchantError("Invalid JPEG reference.");
  referenceImage=v;
 }
 return {kind:"civil-concept",cityName:b.cityName,buildings,glass:b.glass as CivilBrief["glass"],neon:b.neon,...(referenceImage?{referenceImage}:{})};
}
export function brief(raw:unknown):ProductionBrief{
 if(raw&&typeof raw==="object"&&"kind" in raw)return civilBrief(raw);
  const b=object(raw,["businessName","location","officialWebsite","objective","fidelity","identityConfirmed"]);
  const url=field(b.officialWebsite,2048);
  let u:URL;try{u=new URL(url);}catch{throw new MerchantError("Use the official HTTPS website.");}
  const rawHost=url.match(/^https:\/\/([^/?#]+)(?:[/?#]|$)/)?.[1]??"";
  if(!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?::443)?$/i.test(rawHost)||u.protocol!=="https:"||u.username||u.password||u.hash||u.port||/\s|\\/.test(url)||!/^https:\/\//.test(url)||!/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/.test(u.hostname)||/\.(local|localhost|internal|test|invalid|example)$/.test(u.hostname))throw new MerchantError("Use a public HTTPS website without credentials.");
  if(b.identityConfirmed!==true||!(b.fidelity==="faithful-reconstruction"||b.fidelity==="concept-redesign"))throw new MerchantError("Confirm the business identity and choose fidelity.");
  return {businessName:field(b.businessName,160),location:field(b.location,300),officialWebsite:url,objective:field(b.objective,2000),fidelity:b.fidelity,identityConfirmed:true};
}
export function hash(b:ProductionBrief){return createHash("sha256").update(JSON.stringify(b)).digest("hex");}
export interface Ports {
  get(id:string):Promise<Job|null>;
  create(id:string,b:ProductionBrief,hash:string):Promise<void>;
  claim(id:string,worker:string):Promise<boolean>;
  acknowledge(id:string,worker:string,project:string):Promise<boolean>;
  cancel(id:string):Promise<boolean>;
  report?(id:string,worker:string,project:string,previous:CivilProgress|null,next:CivilProgress):Promise<boolean>;
}
export async function operate(raw:unknown,p:Ports,allowCivil=false){
  const x=object(raw,["operation","requestId","brief","confirmed","workerId","localProjectId","progress"]);
  const id=ident(x.requestId,uuid);
  if(x.operation==="submit"){
    if(Object.keys(x).length!==4||x.confirmed!==true)throw new MerchantError("Explicit private intake authorization required.");
    const b=brief(x.brief);if("kind" in b&&!allowCivil)throw new MerchantError("Civil concept production is disabled.",503);const h=hash(b);let row=await p.get(id);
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
  if(x.operation==="report"&&Object.keys(x).length===5){
    const worker=ident(x.workerId,hex),project=ident(x.localProjectId,hex);
    if(!("kind" in row.brief)||row.state!=="imported"||row.workerId!==worker||row.localProjectId!==project||!p.report)throw new MerchantError("Civil progress does not match its receiver.",409);
    const v=object(x.progress,["state","completed","total"]);
    const states=["queued","running","cancelling","ready-for-review","failed","cancelled","interrupted"];
    if(typeof v.state!=="string"||!states.includes(v.state)||typeof v.completed!=="number"||!Number.isInteger(v.completed)||v.completed<0||v.total!==row.brief.buildings.length||v.completed>Number(v.total)||(v.state==="ready-for-review"&&v.completed!==v.total))throw new MerchantError("Invalid city progress.");
    const next={state:v.state,completed:v.completed,total:v.total} as CivilProgress,previous=row.progress??null;
    if(JSON.stringify(previous)===JSON.stringify(next))return row;
    if(previous&&(next.completed<previous.completed||["ready-for-review","failed","cancelled","interrupted"].includes(previous.state)||(previous.state!=="queued"&&next.state==="queued")||(previous.state==="cancelling"&&["queued","running"].includes(next.state))))throw new MerchantError("Stale city progress.",409);
    if(!await p.report(id,worker,project,previous,next))throw new MerchantError("Progress changed; retry.",409);
    return p.get(id);
  }
  if(x.operation==="cancel"&&Object.keys(x).length===2){
    if(row.state==="cancelled")return row;
    if(row.state!=="queued"||!await p.cancel(id))throw new MerchantError("Only waiting requests can be cancelled here.",409);
    return p.get(id);
  }
  throw new MerchantError("Unsupported merchant operation.");
}

