import "server-only";
import { createHash } from "node:crypto";
import { parseSkipperDatabaseInteger } from "./skipper-database-integer";
import { sql } from "drizzle-orm";
import { getValidSkipperGoogleAccessToken } from "@/lib/agent-plugins/google-token";
import { getSkipperGoogleConfig } from "./skipper-google-config";
import { normalizeCorrespondenceAddress } from "./skipper-correspondence-identity";
import { readSkipperBoundedJson } from "./skipper-bounded-json";
import { inspectLockedSkipperCampaignReplyRecipient } from "./skipper-campaign-reply-recipient";
import type { inspectLockedSkipperCampaignReplyCandidates } from "./skipper-campaign-reply-candidates";
import { createSkipperCampaignReplyMailboxGuard } from "./skipper-campaign-reply-mailbox";

type Page = NonNullable<Awaited<ReturnType<typeof inspectLockedSkipperCampaignReplyCandidates>>>;
type Tx = Parameters<typeof inspectLockedSkipperCampaignReplyRecipient>[0];
const providerId = /^[A-Za-z0-9_-]{1,191}$/;
const reject = (): never => { throw new Error("CAMPAIGN_EXTERNAL_ANSWER_UNCONFIRMED"); };
function own(v: unknown, k: string): unknown {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  return Object.getOwnPropertyDescriptor(v,k)?.value;
}
function address(message: unknown, name: string) {
  const headers = own(own(message,"payload"),"headers");
  if (!Array.isArray(headers) || headers.length > 100) return null;
  const matches = headers.filter(h => typeof own(h,"name")==="string" &&
    (own(h,"name") as string).toLowerCase()===name);
  const value = matches.length===1 ? own(matches[0],"value") : null;
  return typeof value==="string" ? normalizeCorrespondenceAddress(value) : null;
}

/** Only a verified later SENT message from the dedicated mailbox directly to
 * the original recipient on the same thread can retire an individual reply.
 * No message body, mailbox-wide search, provider send or consent change. */
export function hasVerifiedExternalAnswer(thread: unknown, candidate: Page["candidates"][number],
  mailbox: string, recipient: string, now = Date.now()): boolean {
  if (own(thread,"id")!==candidate.providerThreadId) return reject();
  const raw = own(thread,"messages");
  if (!Array.isArray(raw) || raw.length===0 || raw.length>250) return reject();
  const ids = new Set<string>();
  let found = false, answered = false;
  for (const m of raw) {
    const id = own(m,"id"), date = own(m,"internalDate"), labels = own(m,"labelIds");
    if (typeof id!=="string" || !providerId.test(id) || ids.has(id) ||
        own(m,"threadId")!==candidate.providerThreadId ||
        typeof date!=="string" || !/^[0-9]{1,16}$/.test(date) ||
        !Number.isSafeInteger(Number(date)) || Number(date)<=0 || Number(date)>now ||
        !Array.isArray(labels) || labels.length>100 ||
        labels.some(l=>typeof l!=="string" || !providerId.test(l)) ||
        new Set(labels).size!==labels.length) return reject();
    ids.add(id);
    const unusable = labels.some(l=>["DRAFT","SPAM","TRASH"].includes(l));
    if (id===candidate.providerMessageId) {
      if (unusable || labels.includes("SENT") || Number(date)!==candidate.receivedAtMs ||
          address(m,"from")!==recipient || address(m,"to")!==mailbox) return reject();
      found = true;
    } else if (!unusable && labels.includes("SENT") && Number(date)>candidate.receivedAtMs &&
        address(m,"from")===mailbox && address(m,"to")===recipient) {
      answered = true;
    }
  }
  if (!found) return reject();
  return answered;
}

/** Called while the same scheduler/scope lock and verified candidate page
 * are held. The next scheduler run skips only this immutable incoming ID. */
export async function retireLockedSkipperExternallyAnsweredReply(
  tx: Tx, runId: string, page: Page, signal: AbortSignal, assertCurrent: ()=>void
): Promise<boolean> {
  const guard = createSkipperCampaignReplyMailboxGuard(signal);
  if (!guard) return reject();
  const current = () => { assertCurrent(); signal.throwIfAborted(); guard.assertIdentity(page.mailboxKey,page.agentId); };
  current();
  for (const candidate of page.candidates) {
    const recipient = await inspectLockedSkipperCampaignReplyRecipient(tx,runId,candidate.incomingId,signal);
    current();
    if (!recipient) continue;
    const owner = recipient.ownership.ownership, scope = recipient.replyScope.scope;
    if (recipient.incomingId!==candidate.incomingId || recipient.memberId!==candidate.memberId ||
        recipient.receivedAtMs!==candidate.receivedAtMs || recipient.providerAcceptedAtMs!==candidate.providerAcceptedAtMs ||
        recipient.recipientVerified!==true || recipient.messageOwnershipVerified!==true || recipient.checkedInTransaction!==true ||
        scope.campaignRequestId!==page.campaignRequestId || scope.authorityGeneration!==page.authorityGeneration ||
        scope.authorizedBy!==page.authorizedBy || scope.expiresAt<=Math.floor(Date.now()/1000) ||
        owner.mailboxKey!==candidate.mailboxKey || owner.agentId!==candidate.agentId ||
        owner.providerMessageId!==candidate.providerMessageId || owner.providerThreadId!==candidate.providerThreadId) return reject();
    const mailbox = getSkipperGoogleConfig().mailbox.trim().toLowerCase();
    guard.assertIdentity(candidate.mailboxKey,candidate.agentId);
    const token = await getValidSkipperGoogleAccessToken(signal);
    current();
    if (typeof token!=="string" || !token || token.length>16384 || /[\s\x00-\x1f\x7f]/.test(token)) return reject();
    async function get(url: string | URL, max: number) {
      current();
      const deadline=AbortSignal.any([signal,AbortSignal.timeout(10000)]);
      const response=await fetch(url,{method:"GET",headers:{Authorization:"Bearer "+token,Accept:"application/json"},
        cache:"no-store",redirect:"error",signal:deadline});
      try {
        const data=await readSkipperBoundedJson(response,max,deadline);
        current();
        return data;
      } catch {
        if(response.body&&!response.body.locked) void response.body.cancel().catch(()=>{});
        return reject();
      }
    }
    const profile=await get("https://gmail.googleapis.com/gmail/v1/users/me/profile",65536);
    const email=own(profile,"emailAddress");
    if (typeof email!=="string" || email.trim().toLowerCase()!==mailbox) return reject();
    const url=new URL("https://gmail.googleapis.com/gmail/v1/users/me/threads/"+encodeURIComponent(candidate.providerThreadId));
    url.searchParams.set("format","metadata");
    url.searchParams.set("fields","id,messages(id,threadId,internalDate,labelIds,payload(headers(name,value)))");
    for (const name of ["From","To"]) url.searchParams.append("metadataHeaders",name);
    const thread=await get(url,524288);
    const answered=hasVerifiedExternalAnswer(thread,candidate,mailbox,recipient.recipientEmail);
    current();
    // Process the first eligible candidate only, just as the claim worker does.
    if (!answered) return false;

    const idHash=createHash("sha256").update("skipper-campaign-external-answer-v1:"+candidate.incomingId).digest("hex");
    const id=idHash.slice(0,8)+"-"+idHash.slice(8,12)+"-8"+idHash.slice(13,16)+"-8"+idHash.slice(17,20)+"-"+idHash.slice(20,32);
    const input=JSON.stringify({version:1,incomingId:candidate.incomingId,campaignRequestId:page.campaignRequestId,
      authorityGeneration:page.authorityGeneration,memberId:candidate.memberId,mailboxKey:candidate.mailboxKey,
      agentId:candidate.agentId,providerMessageId:candidate.providerMessageId,providerThreadId:candidate.providerThreadId,
      receivedAtMs:candidate.receivedAtMs});
    const output='{"version":1,"result":"later_sent_message_verified","transmissionAuthorized":false}';
    const [changed]=await tx.execute(sql`
      INSERT INTO executive_agent_audit_logs
        (id,adminUserId,prompt,toolName,actionType,targetType,targetId,inputJson,outputJson,approvalStatus,createdAt)
      VALUES (${id},${page.authorizedBy},NULL,'skipper_campaign_external_answer','reply_already_answered',
        'campaign_incoming_message',${candidate.incomingId},${input},${output},'not_required',UTC_TIMESTAMP())
    `);
    current();
    if (own(changed,"affectedRows")!==1) return reject();
    const [rows]=await tx.execute(sql`
      SELECT id,adminUserId,targetId,inputJson,outputJson,toolName,actionType,targetType,prompt,approvalStatus,
        CASE WHEN createdAt<=UTC_TIMESTAMP() THEN 1 ELSE 0 END AS recorded
      FROM executive_agent_audit_logs WHERE BINARY id=BINARY ${id} LIMIT 2 FOR UPDATE
    `);
    current();
    if (!Array.isArray(rows)||rows.length!==1) return reject();
    const r=rows[0];
    for(const [k,v] of Object.entries({id,adminUserId:page.authorizedBy,targetId:candidate.incomingId,inputJson:input,outputJson:output,
      toolName:"skipper_campaign_external_answer",actionType:"reply_already_answered",targetType:"campaign_incoming_message",
      prompt:null,approvalStatus:"not_required",recorded:1})) if (typeof v==="number" ? parseSkipperDatabaseInteger(own(r,k))!==v : own(r,k)!==v) return reject();
    return true;
  }
  return false;
}
