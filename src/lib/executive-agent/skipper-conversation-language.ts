import { parseSkipperConversationCommand, type SkipperConversationCommand } from "./skipper-conversation-command";

/** A conversational plan is information, never an authorization capability. */
export type CorrespondencePlan = {
  audience: "pending_accounts" | "future_enrollments" | null;
  durationHours: number | null;
  replies: boolean;
  notify: boolean;
};
type Interpretation = {
  command: SkipperConversationCommand;
  plan?: CorrespondencePlan;
  /** Only the original, independently verified, exact governance grammar may mutate. */
  direct: boolean;
};

const normalize = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'")
  .replace(/\s+/g, " ").trim().replace(/^(?:hey\s+)?skipper\b[,!:.\s-]*/, "");
const pending = /\b(?:pending (?:registered )?(?:accounts?|members?|participants?|users?|registrations?|applications?|registrants?)|(?:already|previously) (?:registered|signed up|enrolled)(?: (?:accounts?|members?|participants?|users?|people))?|(?:existing|current) (?:registered )?(?:accounts?|members?|participants?|registrations?)|(?:people|members|users|accounts|registrants|participants|applicants|everyone|those|anyone|individuals)(?: who (?:are|have|is|has))? (?:still )?(?:waiting|awaiting)(?: (?:for )?(?:account )?approval)?|(?:unapproved|not yet approved) (?:accounts?|members?|users?|registrants?|applications?)|(?:people|members|users|individuals|everyone|those|participants) (?:who )?(?:haven't been approved|have not been approved|are waiting to be approved)|(?:people|members|users|individuals|everyone|those|participants) (?:who (?:have|already) |who've |that (?:have|already) )?(?:already )?(?:signed up|registered)\b)/;
const future = /\b(?:newly enrolled (?:registrations|participants)|future (?:enrollments|registrations|signups)|new enrollments|people who (?:sign up|register) (?:from now on|in the future)|(?:new|upcoming) (?:signups|registrations))\b/;
const contact = /\b(?:outreach|reach[ -]?out|contact|email|e-mail|message|follow[ -]?up|solicit|check in|touch base|get in touch|send (?:them|a|an|the)|correspondence|write to|connect with|start a conversation)\b/;
const follow = /^(?:(?:yes|okay|ok|sure|alright|right|please)[,!\s]+)*(?:go ahead|do (?:it|that|so)|handle (?:it|that|them)|make it|set (?:it|the hours|the duration)|you have|you can|i (?:authorize|approve|give|grant)|you(?:'re| are) (?:authorized|approved)|for |the next |(?:and |also )?(?:reply|respond|notify|alert|inform|let me know|keep me)|(?:stop|pause|suspend|revoke) (?:it|that|contacting|emailing|reaching out|the campaign)|(?:how (?:long|many)|what(?:'s| is) (?:the|our) (?:status|progress)))/;
const proposal = /\b(?:campaign|outreach|contact|email|e-mail|message|reach[ -]?out|solicit|follow[ -]?up|correspondence|send|touch base|get in touch)\b/;
const status = /\b(?:status|progress|report|briefing|how many|how long|how much time|time remaining|who (?:has )?(?:responded|replied)|any (?:responses|replies)|heard back)\b/;
const actionDuration = (s:string) => contact.test(s) && /\b(?:hours?|hrs?|days?|weeks?)\b/.test(s);
const unrelated = /\b(?:agents?|buildings?|glbs?|trusts?|vault|password|clients?|site builder|website|studio)\b/;
const contextualFollow = (s:string) => (follow.test(s) || /^(?:the |for )?(?:existing|pending|newly|future|new |unapproved|already|previously)/.test(s) && (pending.test(s)||future.test(s)) || /^\d+\s*(?:hours?|hrs?|days?|weeks?)[.!]?$/.test(s) || new RegExp("^(?:"+words+")\\s*(?:hours?|hrs?|days?|weeks?)[.!]?$").test(s)) && !unrelated.test(s) && (!/^how (?:many|long)\b/.test(s) || /\b(?:outreach|campaign|replies|responses|remaining|left|them|time)\b/.test(s));
const unsafe = /[“”"`]|\b(?:if|hypothetical|example|pretend|simulate|test|do not|don't|never|someone|said|quoted|unless|cancel|instead|except|without)\b/;
const reply = /\b(?:reply|replies|respond|answer (?:them|their|any)|handle (?:their |any |the )?(?:replies|responses)|continue (?:the )?conversation)\b/;
const notify = /\b(?:notify|alert|inform|let me know|keep me (?:informed|updated|posted)|report back|tell me when|give me (?:an? )?update)\b/;
const numbers: Record<string, number> = { one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9, ten:10, eleven:11, twelve:12, thirteen:13, fourteen:14, fifteen:15, sixteen:16, seventeen:17, eighteen:18, nineteen:19, twenty:20, thirty:30, forty:40, fifty:50, sixty:60, seventy:70, eighty:80, ninety:90 };
const words = Object.keys(numbers).join("|");
const durationPattern = new RegExp("\\b(\\d{1,4}|(?:"+words+")(?:[ -](?:one|two|three|four|five|six|seven|eight|nine))?|a|an)\\s*(hours?|hrs?|days?|weeks?)\\b","g");

function duration(s:string): { value: number | null; invalid: boolean } {
  const found = [...s.matchAll(durationPattern)];
  if (/(?:\d+\.\d+|\bminus\s+\d+|-\s*\d+)\s*(?:hours?|hrs?|days?|weeks?)\b/.test(s) || found.length > 1) return {value:null,invalid:true};
  if (!found.length) return {value:null,invalid:false};
  const raw = found[0][1];
  const count = raw === "a" || raw === "an" ? 1 : /^\d+$/.test(raw) ? Number(raw) : raw.split(/[ -]/).reduce((n,w)=>n+(numbers[w] ?? 0),0);
  const unit = found[0][2];
  const value = count * (unit.startsWith("week")?168:unit.startsWith("day")?24:1);
  return {value: value>=1 && value<=720 && Number.isSafeInteger(value)?value:null,invalid: !(value>=1 && value<=720 && Number.isSafeInteger(value))};
}

/** Browser routing hint, not the authorization check. Do not route trusted private intake through it. */
export function isSkipperCorrespondenceCandidate(input:string, hasContext=false):boolean {
  const s=normalize(input);
  if (parseSkipperConversationCommand(input)) return true;
  if (hasContext && contextualFollow(s)) return true;
  return (pending.test(s)||future.test(s)||/\b(?:registrants|signups|registration|pending|approval|participants|registered|signed up|members|accounts)\b/.test(s)) &&
    (proposal.test(s)||status.test(s)) && (contact.test(s)||/\b(?:replies|responses|responded|replied)\b/.test(s));
}

export function readCorrespondencePlan(value:unknown):CorrespondencePlan|null {
  if (!value || typeof value !== "object") return null;
  const p=value as Record<string,unknown>;
  if (!(p.audience===null||p.audience==="pending_accounts"||p.audience==="future_enrollments") ||
    !(p.durationHours===null || (typeof p.durationHours==="number"&&Number.isSafeInteger(p.durationHours)&&p.durationHours>=1&&p.durationHours<=720)) ||
    typeof p.replies!=="boolean" || typeof p.notify!=="boolean") return null;
  return {audience:p.audience,durationHours:p.durationHours,replies:p.replies,notify:p.notify};
}
const describeAudience=(p:CorrespondencePlan)=>p.audience==="pending_accounts"?"existing pending accounts":p.audience==="future_enrollments"?"newly enrolled registrations":"an unspecified audience";
function planResult(p:CorrespondencePlan):Interpretation {
  const scope=describeAudience(p)+(p.replies?", including replies":"")+(p.notify?" and executive notifications":"");
  if (!p.audience||!p.durationHours) return { direct:false,plan:p,command:{kind:"clarify",...(p.audience==="pending_accounts"?{audience:"pending_accounts" as const}:{}),answer:
    "I understand the outreach request for "+scope+". "+
    (!p.audience?"Which audience: existing pending accounts or newly enrolled registrations? ":"")+
    (!p.durationHours?"How long should the authority last? ":"")+"No authority has changed."}};
  return {direct:false,plan:p,command:{kind:"grant",audience:p.audience,durationHours:p.durationHours,replies:p.replies,notify:p.notify}};
}

/** Natural-language understanding and short-lived context are advisory only.
 * No inferred permission, model suggestion or contextual follow-up can enter the live journal.
 */
export function interpretSkipperCorrespondence(input:string, previous:CorrespondencePlan|null=null, suggestion:CorrespondencePlan|null=null):Interpretation|null {
  if (typeof input!=="string"||input.length>16000) return null;
  const s=normalize(input);
  const strict=parseSkipperConversationCommand(input);
  if (strict && ((strict.kind==="status"&&!actionDuration(s))||strict.kind==="control")) return {command:strict,direct:true};
  // Do not persist a V2 advisory plan that omits a requested V3 permission.
  if (strict?.kind==="grant" && strict.specialistConsultation === true) return {command:strict,direct:true};
  if (strict?.kind==="clarify" && strict.reason==="specialist_scope_required") return {command:strict,direct:false};
  if (strict?.kind==="grant") return {command:strict,direct:true,plan:{audience:strict.audience,durationHours:strict.durationHours,replies:strict.replies,notify:strict.notify}};
  const contextual=!!previous && contextualFollow(s);
  if (!isSkipperCorrespondenceCandidate(input,!!previous)) return null;
  // Never inherit a plan from a different topic or treat bare assent as permission.
  const p=contextual?previous:null;
  if (unsafe.test(s) || /\bnot\b/.test(s.replace(/\b(?:not yet approved|have not been approved)\b/g, ""))) return {direct:false,command:{kind:"clarify",answer:"I won't interpret conditional, negated, or quoted language as permission. No authority has changed."}};
  if (contextual && status.test(s) && !actionDuration(s) && !notify.test(s)) return {direct:false,command:{kind:"status"}};
  if (contextual && /^(?:(?:please|okay|ok)[,!\s]+)*(?:stop|pause|suspend|revoke)\b/.test(s)) {
    return {direct:false,command:{kind:"clarify",answer:"I understand you want to stop the outreach campaign. This conversational plan has not activated a campaign. Existing standing authority remains unchanged."}};
  }
  if (status.test(s)&&!actionDuration(s)&&! /\b(?:start|launch|authorize|grant|go ahead|let's|set|allow)\b/.test(s) && (contact.test(s)||/\b(?:replies|responses|responded|replied)\b/.test(s))) return {direct:false,command:{kind:"status"}};
  const a=pending.test(s), b=future.test(s);
  const d=duration(s);
  if ((a&&b)||d.invalid) return {direct:false,command:{kind:"clarify",answer:"Please specify one audience and one duration between 1 and 720 hours. No authority has changed."}};
  if (!contextual&&!a&&!b&&!suggestion && !contact.test(s)) return strict?{command:strict,direct:false}:null;
  // One-off correspondence and unrelated recipient instructions are not broadened.
  if (/\b(?:@|everybody|everyone on (?:the|my) mailing list|all clients|all customers)\b/.test(s)||s.includes("@")) return {direct:false,command:{kind:"clarify",answer:"I can't infer a campaign audience from individual addresses or broader mailing lists. No authority has changed."}};
  const prior = p && ((a && p.audience==="future_enrollments")||(b && p.audience==="pending_accounts")) ? null : p;
  return planResult({
    audience:a?"pending_accounts":b?"future_enrollments":prior?.audience??suggestion?.audience??null,
    durationHours:d.value??prior?.durationHours??null,
    replies:reply.test(s)||!!prior?.replies||!!suggestion?.replies,
    notify:notify.test(s)||!!prior?.notify||!!suggestion?.notify
  });
}


/** Persisted latest-turn metadata only, bound to the authenticated admin by the caller. */
export function recoverSkipperCorrespondenceContext(row: { id: string; createdAt: Date | string | null; plannerMetaJson: string | null } | null | undefined, id: string | undefined, now=Date.now()): CorrespondencePlan | null {
  if (!id || !row || row.id !== id || !row.createdAt || !row.plannerMetaJson) return null;
  const age = now - new Date(row.createdAt).getTime();
  if (!Number.isFinite(age) || age < 0 || age > 10 * 60 * 1000) return null;
  try {
    const meta = JSON.parse(row.plannerMetaJson);
    if (meta?.voiceOperationalData?.correspondenceCommand !== true) return null;
    return readCorrespondencePlan(meta.voiceOperationalData.correspondencePlan);
  } catch { return null; }
}
