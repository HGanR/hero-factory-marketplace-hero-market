export type TrustConversation = { answers: string[] };
const questions = [
"What is the proposed trust name?",
"What is the governing US state (two-letter code)?",
"Who is the grantor or settlor?",
"Who is the initial trustee?",
"Who are the beneficiaries?",
"What are the trust objectives?",
"What assets should Schedule A describe? Say none if not yet funded.",
"Should the trust be revocable or irrevocable?",
"Is its purpose general or ecclesiastical?",
"What is its ecclesiastical purpose? Say not applicable for a general trust.",
"What powers should the trustee have?",
"What distribution terms should apply?",
"What amendment and termination terms should apply?",
"What incapacity and successor trustee terms should apply?",
"Which existing CRM Client ID should this trust belong to? Enter the UUID, or say no client for an unassigned workspace."
];
export function isTrustDelegationRequest(message:string) {
 return /\btrust\b/i.test(message) && /\b(prepare|draft|create|establish|delegate|instruct)\b/i.test(message) && /\b(jarva|jarvo|jarvis|jarvah|trust agreement|express trust|skipper)\b/i.test(message);
}
export function advanceTrustConversation(state:TrustConversation|null,message:string) {
 if (!state) return {state:{answers:[]},answer:"I will coordinate JARVA's draft intake. "+questions[0]};
 if (/^(cancel|cancel trust intake)$/i.test(message.trim())) return {state:null,answer:"Trust intake cancelled. No documents were generated."};
 const a=state.answers;
 if (a.length===questions.length) return {state,answer:"Review the collected terms. Say generate draft to confirm, or cancel trust intake to discard."};
 const v=message.trim();
 if (!v || v.length>2000) return {state,answer:"Please provide an answer of up to 2,000 characters. "+questions[a.length]};
 if (a.length===1 && !/^(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)$/i.test(v)) return {state,answer:questions[1]};
 if (a.length===7 && !/^(revocable|irrevocable)$/i.test(v)) return {state,answer:questions[7]};
 if (a.length===8 && !/^(general|ecclesiastical)$/i.test(v)) return {state,answer:questions[8]};
 if (a.length===14 && !/^(no client|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(v)) return {state,answer:questions[14]};
 const answers=[...a,v];
 if(answers.length===9 && v.toLowerCase()==="general") answers.push("Not applicable");
 return {state:{answers},answer:answers.length===questions.length ? "Please review these proposed terms:\n"+answers.map((value,i)=>questions[i]+" "+value).join("\n")+"\nSay generate draft to confirm, or cancel trust intake." : questions[answers.length]};
}
export function confirmedTrustAssignment(state:TrustConversation|null,message:string) {
 if(!state || state.answers.length!==questions.length || !/^(?:(?:hey )?skipper[, ]+)?(?:please )?(?:generate|create|prepare) (?:the |my )?draft(?: please)?[.!?]*$/i.test(message.trim())) return null;
 const a=state.answers;
 return {trustId:"new",...(a[14].toLowerCase()==="no client"?{}:{clientId:a[14]}),revocability:a[7].toLowerCase(),purpose:a[8].toLowerCase(),intake:{schemaVersion:1,trustName:a[0],governingState:a[1].toUpperCase(),grantor:{name:a[2]},trustee:{name:a[3]},beneficiariesSummary:a[4],objectives:a[5],assetScheduleNotesDraft:a[6],...(a[8].toLowerCase()==="ecclesiastical"?{spiritualOrEcclesiasticalNotes:a[9]}:{})},trusteePowers:a[10],distributionTerms:a[11],amendmentAndTerminationTerms:a[12],incapacityAndSuccessionTerms:a[13],certificateOfTrust:true};
}
