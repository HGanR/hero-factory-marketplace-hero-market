"use client";

import { useRef, useState } from "react";
import { ROADMAP_STAGES, ROADMAP_FOCUSES, parseMemberId, parseMembers, parseReplies, parseProgressSnapshot, suggestedAgentNames, type MemberEntry, type ReplyEntry, type ProgressSnapshot } from "@/lib/executive-agent/skipper-entrepreneur-panel-state";
import type { RoadmapFocus } from "@/lib/executive-agent/skipper-entrepreneur-roadmap";

const endpoint="/api/admin/executive-agent/skipper/entrepreneur-roadmap";
const button="rounded-md border border-cyan-500/55 bg-cyan-950/35 px-3 py-2 text-xs text-cyan-100 hover:border-cyan-200 disabled:cursor-not-allowed disabled:opacity-40";
const field="w-full min-w-0 rounded-md border border-cyan-800 bg-slate-950/70 p-2 text-xs text-cyan-50 focus:border-cyan-300";
const card="space-y-2 rounded-md border border-cyan-800/80 bg-slate-950/65 p-3";
const messages:Record<string,string>={
  DISABLED:"Roadmap preview is not enabled in this environment.",
  ISOLATION_REQUIRED:"The isolated validation database is required.",
  CONSENT_UNAVAILABLE:"Verified correspondence consent is unavailable or suppressed.",
  CONSENT_CHANGED:"Member enrollment changed. No draft can be prepared.",
  PROGRESS_EXPIRED:"Saved progress expired. It may be erased.",
  PROGRESS_UNAVAILABLE:"The saved profile is unavailable. Refresh before making a change.",
  REVISION_CONFLICT:"The member record changed. Reload before trying another action.",
  EVIDENCE_UNAVAILABLE:"Matched reply evidence is unavailable.",
  REPLY_ALREADY_USED:"This reply was already recorded.",
  STAGE_MISMATCH:"The member's stage changed. Reload the record.",
  UNAUTHORIZED:"Executive authorization is required.",
};
const messageFor=(code:string)=>messages[code]??"The request could not be verified. Reload before taking another action.";
async function request(path:"directory"|"progress", body:object):Promise<unknown>{
  const res=await fetch(endpoint+"/"+path,{method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",
    headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(18000)});
  const data=await res.json();
  if(!res.ok)throw new Error(messageFor(typeof data?.code==="string"?data.code:""));
  return data;
}

export function SkipperEntrepreneurDevelopmentPanel(){
  const [members,setMembers]=useState<MemberEntry[]|null>(null);
  const [memberValue,setMemberValue]=useState("");
  const [replies,setReplies]=useState<ReplyEntry[]|null>(null);
  const [snapshot,setSnapshot]=useState<ProgressSnapshot|null>(null);
  const [loadedMember,setLoadedMember]=useState<number|null>(null);
  const [focus,setFocus]=useState<RoadmapFocus>("undecided");
  const [evidence,setEvidence]=useState("");
  const [summary,setSummary]=useState("");
  const [confirmed,setConfirmed]=useState(false);
  const [management,setManagement]=useState<"pause"|"decline"|"delete"|null>(null);
  const [managementConfirmed,setManagementConfirmed]=useState(false);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const running=useRef(false);
  const memberId=parseMemberId(memberValue);
  const current=memberId!==null && loadedMember===memberId?snapshot:null;
  const roadmap=current?.roadmap??null;
  const enroll=!!current && current.revision===0 && !current.blockedReason && !roadmap;
  const answer=!!current && !current.blockedReason && roadmap?.state==="draft" && !!roadmap.stage;
  const validEvidence=/^[a-f0-9]{64}$/.test(evidence);
  const suggestedAgents=suggestedAgentNames(roadmap?.suggestedServices??[]);

  function clearReview(){setEvidence("");setSummary("");setConfirmed(false);setManagement(null);setManagementConfirmed(false);}
  function selectMember(value:string){
    if(running.current)return;
    setMemberValue(value);setLoadedMember(null);setSnapshot(null);setReplies(null);setFocus("undecided");clearReview();setNotice("");setError("");
  }
  async function run(work:()=>Promise<void>,mutation=false){
    if(running.current)return;
    running.current=true;setBusy(true);setNotice("");setError("");
    try{await work();}
    catch(e){setError(e instanceof Error?e.message:"Request unavailable.");if(mutation){setSnapshot(null);setLoadedMember(null);clearReview();setNotice("Outcome not confirmed. Reload the member before repeating any action.");}}
    finally{running.current=false;setBusy(false);}
  }
  function directory(){
    void run(async()=>{setMembers(null);const items=parseMembers(await request("directory",{memberId:null}));if(!items)throw new Error("Unverified member list.");setMembers(items);});
  }
  function load(){
    if(memberId===null)return;
    const id=memberId;
    void run(async()=>{
      setSnapshot(null);setLoadedMember(null);setReplies(null);clearReview();
      const parsed=parseProgressSnapshot(await request("progress",{action:"preview",memberId:id}));
      if(!parsed)throw new Error("Unverified roadmap response.");
      setSnapshot(parsed);setLoadedMember(id);setFocus(parsed.profile?.focus??"undecided");
      if(!parsed.blockedReason && (parsed.revision===0 || parsed.roadmap?.state==="draft")){
        try{const items=parseReplies(await request("directory",{memberId:id}),id);if(!items)throw new Error("Unverified reply list.");setReplies(items);}
        catch{setNotice("Roadmap loaded. Matched replies could not be listed; use the Inbox Signals record ID if available.");}
      }
    });
  }
  function saveReview(){
    if(!current || memberId===null || !confirmed || !validEvidence || (!enroll && !(answer&&summary.trim())))return;
    const body=enroll?{action:"enroll",memberId,revision:current.revision,incomingId:evidence,focus,memberConfirmed:true}
      :{action:"answer",memberId,revision:current.revision,incomingId:evidence,stage:roadmap!.stage,summary:summary.trim(),focus,reviewed:true};
    void run(async()=>{
      const parsed=parseProgressSnapshot(await request("progress",body));
      if(!parsed || parsed.revision!==current.revision+1)throw new Error("Unverified saved revision.");
      setSnapshot(parsed);setFocus(parsed.profile?.focus??focus);clearReview();setNotice("Reviewed progress saved. No email was sent.");
    },true);
  }
  function manage(){
    if(!current || memberId===null || !management || !managementConfirmed || current.revision===0)return;
    const action=management;
    void run(async()=>{
      const data=await request("progress",{action,memberId,revision:current.revision});
      if(action==="delete"){
        if(!data || typeof data!=="object" || !("draftOnly" in data) || data.draftOnly!==true || !("deleted" in data) || data.deleted!==true)throw new Error("Unverified erasure response.");
        setSnapshot(null);setLoadedMember(null);setReplies(null);setNotice("Roadmap erased. Reload to verify. Do not reuse past consent.");
      }else{
        const parsed=parseProgressSnapshot(data);
        if(!parsed || parsed.revision!==current.revision+1 || parsed.roadmap?.email!==null)throw new Error("Unverified participation change.");
        setSnapshot(parsed);setNotice("Roadmap participation updated. Existing email preferences are separate.");
      }
      clearReview();
    },true);
  }
  return <section aria-label="Entrepreneurial Development" className="min-w-0 space-y-3 rounded-lg border border-cyan-400/55 bg-gradient-to-br from-[#102b40] via-[#071526] to-[#17112e] p-3 text-cyan-50">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><h2 className="text-sm font-semibold text-cyan-100">Entrepreneurial Development</h2><p className="text-xs text-slate-300">From Imagination to Monetization</p></div>
      <span className="rounded-full border border-cyan-700 px-2 py-1 text-[10px] text-cyan-200">Draft only · validation</span>
    </div>
    <div className={card}>
      <button type="button" className={button} disabled={busy} onClick={directory}>Load verified members</button>
      {members!==null && <label className="block space-y-1 text-xs">Recent verified members
        <select className={field} value={members.some(m=>String(m.memberId)===memberValue)?memberValue:""} disabled={busy} onChange={e=>selectMember(e.target.value)}>
          <option value="">{members.length?"Select member":"No verified members found"}</option>
          {members.map(m=><option key={m.memberId} value={m.memberId}>{m.username||"Member"} #{m.memberId}{m.hasProgress?" · Roadmap":""}</option>)}
        </select>
      </label>}
      <label className="block space-y-1 text-xs">Member ID<input className={field} value={memberValue} inputMode="numeric" maxLength={10} disabled={busy} onChange={e=>selectMember(e.target.value)} placeholder="Member ID"/></label>
      <button type="button" className={button} disabled={busy||memberId===null} onClick={load}>{busy?"Working…":"Load / refresh roadmap"}</button>
    </div>
    {error && <p role="alert" className="text-xs text-amber-300">{error}</p>}
    {notice && <p role="status" className="text-xs text-cyan-200">{notice}</p>}
    {current && <>
      <div className={card}>
        <div className="flex justify-between text-xs"><strong>Member #{memberId}</strong><span>Revision {current.revision}</span></div>
        {current.blockedReason?<p role="status" className="text-xs text-amber-300">{messageFor(current.blockedReason)}</p>:
          !roadmap?<p className="text-xs text-slate-300">No roadmap enrolled. Explicit member assent is required.</p>:
          <><p className="text-xs text-cyan-200">{roadmap.state==="paused"?"Participation inactive":roadmap.state==="review"?"Executive review required":ROADMAP_STAGES.find(s=>s.id===roadmap.stage)?.label}</p>
            {roadmap.state!=="paused" && <><progress max={8} value={roadmap.completed.length} aria-label="Reviewed development stages" className="h-2 w-full accent-cyan-400"/>
              <p className="text-xs text-slate-300">{roadmap.completed.length} of 8 stages reviewed</p>
              <ol className="grid grid-cols-2 gap-1 text-[11px]">{ROADMAP_STAGES.map(s=><li key={s.id} aria-current={roadmap.stage===s.id?"step":undefined} className={"rounded border px-2 py-1 "+(roadmap.completed.includes(s.id)?"border-cyan-700 text-cyan-200":roadmap.stage===s.id?"border-cyan-200 bg-cyan-900/50":"border-slate-800 text-slate-400")}>{roadmap.completed.includes(s.id)?"✓ ":""}{s.label}</li>)}</ol>
            </>}
          </>}
      </div>
      {current.profile && <div className={card}>
        <h3 className="text-xs font-semibold text-cyan-300">Reviewed member profile</h3>
        <p className="text-xs">Focus: {ROADMAP_FOCUSES.find(f=>f.id===current.profile?.focus)?.label}</p>
        {current.profile.reviewedAnswers.length===0?<p className="text-xs text-slate-400">No reviewed answers yet.</p>:<dl className="space-y-2">{current.profile.reviewedAnswers.map(a=><div key={a.stage}><dt className="text-xs text-cyan-300">{ROADMAP_STAGES.find(s=>s.id===a.stage)?.label}</dt><dd className="whitespace-pre-wrap break-words text-xs text-slate-200">{a.summary}</dd></div>)}</dl>}
      </div>}
      {roadmap?.nextAction && <div className={card}><h3 className="text-xs font-semibold text-cyan-300">Next milestone</h3><p className="text-xs">{roadmap.nextAction}</p>
        {roadmap.suggestedServices.length>0 && <><h4 className="text-xs text-cyan-300">Suggested services</h4><ul className="list-inside list-disc text-xs">{roadmap.suggestedServices.map(s=><li key={s}>{s}</li>)}</ul></>}
        {suggestedAgents.length>0 && <><h4 className="text-xs text-cyan-300">Suggested agents (not assigned)</h4><ul className="list-inside list-disc text-xs">{suggestedAgents.map(a=><li key={a}>{a}</li>)}</ul></>}
      </div>}
      {roadmap?.email && <div className={card}><h3 className="text-xs font-semibold text-cyan-300">Proposed correspondence — not sent</h3><p className="text-xs font-semibold">{roadmap.email.subject}</p><pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words font-sans text-xs text-slate-200">{roadmap.email.bodyText}</pre></div>}
      {(enroll||answer) && <div className={card}>
        <h3 className="text-xs font-semibold text-cyan-300">{enroll?"Confirm roadmap opt-in":"Record reviewed reply"}</h3>
        <p className="text-xs text-slate-300">Review the original correspondence in Inbox Signals first. A matched reply alone is not consent.</p>
        {replies!==null && <label className="block text-xs">Recent matched replies<select className={field} value={replies.some(r=>r.incomingId===evidence)?evidence:""} disabled={busy} onChange={e=>{setEvidence(e.target.value);setConfirmed(false);}}>
          <option value="">{replies.length?"Select reviewed reply":"No matched replies found"}</option>
          {replies.map(r=><option key={r.incomingId} value={r.incomingId}>{new Date(r.receivedAt*1000).toLocaleString()} · {r.incomingId.slice(0,10)}</option>)}
        </select></label>}
        <label className="block text-xs">Matched reply ID<input className={field} value={evidence} disabled={busy} maxLength={64} onChange={e=>{setEvidence(e.target.value);setConfirmed(false);}}/></label>
        <label className="block text-xs">Business focus<select className={field} value={focus} disabled={busy} onChange={e=>{setFocus(e.target.value as RoadmapFocus);setConfirmed(false);}}>{ROADMAP_FOCUSES.map(f=><option key={f.id} value={f.id}>{f.label}</option>)}</select></label>
        {answer && <label className="block text-xs">Reviewed summary (no credentials or sensitive account details)<textarea className={field} rows={4} maxLength={1200} value={summary} disabled={busy} onChange={e=>{setSummary(e.target.value);setConfirmed(false);}}/></label>}
        <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>{enroll?"I verified the member explicitly opted into this roadmap in the selected reply.":"I reviewed the selected reply and confirm the summary accurately reflects the member's answer."}</label>
        <button type="button" className={button} disabled={busy||!confirmed||!validEvidence||(answer&&!summary.trim())} onClick={saveReview}>{enroll?"Save confirmed enrollment":"Save reviewed stage"}</button>
      </div>}
      {current.revision>0 && <details className={card}><summary className="cursor-pointer text-xs text-cyan-300">Manage participation</summary>
        <p className="text-xs text-slate-300">These controls affect only roadmap progress. They do not modify email consent or send messages.</p>
        <div className="flex flex-wrap gap-2">{(["pause","decline","delete"] as const).map(action=><button type="button" className={button+" capitalize"} key={action} aria-pressed={management===action} disabled={busy||(action!=="delete"&&(!roadmap||roadmap.state==="paused"||!!current.blockedReason))} onClick={()=>{setManagement(action);setManagementConfirmed(false);}}>{action==="delete"?"Erase roadmap":action}</button>)}</div>
        {management && <><label className="flex gap-2 text-xs"><input type="checkbox" checked={managementConfirmed} disabled={busy} onChange={e=>setManagementConfirmed(e.target.checked)}/>{management==="delete"?"Permanently erase the saved roadmap. Do not reuse old consent.":"Confirm this roadmap participation change."}</label>
          <button className={button} type="button" disabled={busy||!managementConfirmed} onClick={manage}>Confirm {management}</button></>}
      </details>}
    </>}
  </section>;
}
