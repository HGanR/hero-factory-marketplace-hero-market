import type { RoadmapDraft, RoadmapFocus, RoadmapStage } from "./skipper-entrepreneur-roadmap";
export const ROADMAP_STAGES: readonly {id: RoadmapStage; label: string}[] = [
  {id:"vision",label:"Imagination"},{id:"resources",label:"Discovery"},{id:"offer",label:"Opportunity"},{id:"validation",label:"Validation"},
  {id:"foundation",label:"Foundation"},{id:"build",label:"Development"},{id:"launch",label:"Monetization"},{id:"scale",label:"Expansion"},
];
export const ROADMAP_FOCUSES: readonly {id: RoadmapFocus; label: string}[] = [
  {id:"undecided",label:"Undecided"},{id:"creative",label:"Creative business"},{id:"service_business",label:"Service business"},
  {id:"digital_product",label:"Digital product"},{id:"virtual_experience",label:"Virtual experience"},
];
export type MemberEntry = {memberId:number; username:string; hasProgress:boolean};
export type ReplyEntry = {incomingId:string; receivedAt:number};
export type Profile = {focus: RoadmapFocus; reviewedAnswers: {stage:RoadmapStage; summary:string}[]};
export type ProgressSnapshot = {draftOnly:true; revision:number; roadmap:RoadmapDraft|null; profile:Profile|null; blockedReason?:string};
const obj = (x:unknown): Record<string,unknown>|null => x && typeof x==="object" && !Array.isArray(x) ? x as Record<string,unknown> : null;
const str = (x:unknown,max:number):x is string => typeof x==="string" && x.length<=max;
const stage = (x:unknown):x is RoadmapStage => ROADMAP_STAGES.some(s=>s.id===x);
const focus = (x:unknown):x is RoadmapFocus => ROADMAP_FOCUSES.some(s=>s.id===x);
const integer = (x:unknown,max:number,min=0):x is number => typeof x==="number" && Number.isSafeInteger(x) && x>=min && x<=max;
export function parseMemberId(value:string):number|null {
  const n = /^[1-9][0-9]{0,9}$/.test(value) ? Number(value) : NaN;
  return integer(n,2147483647,1) ? n : null;
}
export function parseMembers(input:unknown):MemberEntry[]|null {
  const x=obj(input);
  if(x?.draftOnly!==true || !Array.isArray(x.members) || x.members.length>30) return null;
  const entries:MemberEntry[]=[];
  for(const item of x.members) { const v=obj(item); if(!v || !integer(v.memberId,2147483647,1) || !str(v.username,120) || typeof v.hasProgress!=="boolean")return null;
    entries.push({memberId:v.memberId,username:v.username,hasProgress:v.hasProgress}); }
  return entries;
}
export function parseReplies(input:unknown,memberId:number):ReplyEntry[]|null {
  const x=obj(input);
  if(x?.draftOnly!==true || x.memberId!==memberId || !Array.isArray(x.replies) || x.replies.length>30)return null;
  const entries:ReplyEntry[]=[];
  for(const item of x.replies){const v=obj(item);if(!v || typeof v.incomingId!=="string" || !/^[a-f0-9]{64}$/.test(v.incomingId) || !integer(v.receivedAt,253402300799,1))return null;
    entries.push({incomingId:v.incomingId,receivedAt:v.receivedAt});}
  return entries;
}
export function parseProgressSnapshot(input:unknown):ProgressSnapshot|null {
  const x=obj(input);
  if(x?.draftOnly!==true || !integer(x.revision,4294967294))return null;
  const result:ProgressSnapshot={draftOnly:true,revision:x.revision,roadmap:null,profile:null};
  if(x.blockedReason!==undefined){if(!str(x.blockedReason,80) || x.roadmap!==null)return null;result.blockedReason=x.blockedReason;}
  if(x.roadmap===null)return result;
  const r=obj(x.roadmap);
  if(!r || x.revision===0 || r.version!=="2026-12-21.v1" || !["draft","paused","review"].includes(String(r.state)) ||
     !(r.stage===null || stage(r.stage)) || !Array.isArray(r.completed) || r.completed.length>8 || !r.completed.every((s,i)=>s===ROADMAP_STAGES[i].id) ||
     !Array.isArray(r.suggestedServices) || r.suggestedServices.length>15 || !r.suggestedServices.every(s=>str(s,120)) ||
     !(r.nextAction===null || str(r.nextAction,1000)))return null;
  const email=obj(r.email);
  if(r.state==="draft"){if(!stage(r.stage) || r.stage!==ROADMAP_STAGES[r.completed.length]?.id || !email || !str(email.subject,300) || !str(email.bodyText,8000))return null;}
  else if(r.email!==null || r.stage!==null)return null;
  if(x.profile!==undefined && x.profile!==null){
    const p=obj(x.profile);
    if(!p || !focus(p.focus) || r.state==="paused" || !Array.isArray(p.reviewedAnswers) || p.reviewedAnswers.length!==r.completed.length)return null;
    const answers:Profile["reviewedAnswers"]=[];
    for(let i=0;i<p.reviewedAnswers.length;i++){const a=obj(p.reviewedAnswers[i]);if(!a || !stage(a.stage) || a.stage!==r.completed[i] || !str(a.summary,1200))return null;answers.push({stage:a.stage,summary:a.summary});}
    result.profile={focus:p.focus,reviewedAnswers:answers};
  }
  result.roadmap=r as unknown as RoadmapDraft;
  return result;
}
export const suggestedAgentNames = (services: readonly string[]) => {
  const names=new Set<string>();
  for(const service of services){
    if(service==="Business Growth")names.add("Bentley — Revenue OS");
    if(service==="Digital Trust & Smart Trust OS")names.add("Jarva — Trust Advisor");
    if(service==="Financial Readiness")names.add("Eleanor — Accounting");
    if(service==="Digital Presence")names.add("Stephon — Site Builder");
  }
  return [...names];
};
