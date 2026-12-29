import "server-only";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { withSkipperCommercialDb } from "./skipper-commercial-db";
import { getSkipperGoogleConfig } from "./skipper-google-config";
import { getValidSkipperGoogleAccessToken } from "@/lib/agent-plugins/google-token";
import { readSkipperBoundedJson } from "./skipper-bounded-json";
import { SKIPPER_EMAIL_CONSENT_VERSION } from "@/lib/marketplace/skipper-email-verification-store";

const ACTION = "skipper_email_delivery_diagnostic";
const safeAddress = (v: unknown): v is string => typeof v === "string" && v.length <= 254 && /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,63}$/.test(v);

export function getEmailDiagnosticConfiguration(env: Readonly<Record<string,string|undefined>> = process.env) {
  if (env.VERCEL_ENV !== "production" || env.SKIPPER_EMAIL_DIAGNOSTIC_ENABLED !== "true" ||
      env.SKIPPER_CAMPAIGN_VALIDATION_MODE !== undefined || env.SKIPPER_CAMPAIGN_VALIDATION_DATABASE_URL !== undefined) return null;
  const recipient = env.SKIPPER_EMAIL_DIAGNOSTIC_RECIPIENT;
  if (!safeAddress(recipient)) return null;
  const h = createHash("sha256").update(ACTION + ":" + recipient).digest("hex");
  return Object.freeze({recipient,id:[h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20,32)].join("-")});
}
type Config = NonNullable<ReturnType<typeof getEmailDiagnosticConfiguration>>;
const assertCurrent = (config:Config,signal:AbortSignal) => {
  signal.throwIfAborted();
  if (getEmailDiagnosticConfiguration()?.id !== config.id) throw new Error("Diagnostic unavailable");
};
function row(rows:unknown) {
  if (!Array.isArray(rows) || rows.length !== 1 || !rows[0] || typeof rows[0] !== "object") throw new Error("Diagnostic unavailable");
  return rows[0] as Record<string,unknown>;
}
function integer(v:unknown):number {
  if (typeof v === "string" && /^[0-9]+$/.test(v)) v = Number(v);
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0) throw new Error("Diagnostic unavailable");
  return v;
}
function status(rows:unknown):"not_attempted"|"accepted"|"review_required" {
  if (!Array.isArray(rows) || rows.length > 1) throw new Error("Diagnostic unavailable");
  if (!rows.length) return "not_attempted";
  try { const r=row(rows); return r.toolName===ACTION && JSON.parse(String(r.outputJson)).state==="accepted"?"accepted":"review_required"; }
  catch {return "review_required";}
}
async function evidence(config:Config,signal:AbortSignal) {
  assertCurrent(config,signal);
  const recipient=config.recipient;
  return withSkipperCommercialDb(async db=>{
    const [members]=await db.execute(sql`
      SELECT COUNT(DISTINCT m.id) AS members,
        COUNT(DISTINCT CASE WHEN m.isApproved=0 THEN m.id END) AS pending,
        COUNT(DISTINCT CASE WHEN m.isApproved=0 AND e.memberId IS NOT NULL AND p.memberId IS NOT NULL AND v.memberId IS NOT NULL THEN m.id END) AS verified
      FROM marketplace_users m
      LEFT JOIN skipper_autonomous_correspondence_enrollments e ON e.memberId=m.id
        AND e.revokedAt IS NULL AND e.enrolledAt<=UTC_TIMESTAMP() AND e.consentVersion=${SKIPPER_EMAIL_CONSENT_VERSION}
        AND BINARY e.recipientEmail=BINARY LOWER(TRIM(m.email))
      LEFT JOIN skipper_correspondence_preferences p ON p.memberId=m.id
        AND p.suppressedAt IS NULL AND p.consentRecordedAt IS NOT NULL AND p.consentRecordedAt<=UTC_TIMESTAMP()
        AND p.consentRecordedAt=e.consentRecordedAt AND BINARY p.recipientEmail=BINARY e.recipientEmail
      LEFT JOIN skipper_email_verifications v ON v.memberId=m.id
        AND v.revokedAt IS NULL AND v.consumedAt IS NOT NULL AND v.createdAt<=v.consumedAt AND v.consumedAt<v.expiresAt
        AND v.consumedAt<=e.enrolledAt AND v.consentVersion=e.consentVersion AND e.consentRecordedAt<=v.createdAt
        AND BINARY v.recipientEmail=BINARY e.recipientEmail
      WHERE BINARY LOWER(TRIM(m.email))=BINARY ${recipient}
    `);
    const [blocks]=await db.execute(sql`
      SELECT EXISTS(SELECT 1 FROM skipper_correspondence_preferences p WHERE p.suppressedAt IS NOT NULL AND
        (BINARY LOWER(TRIM(p.recipientEmail))=BINARY ${recipient}
          OR p.memberId IN (SELECT id FROM marketplace_users WHERE BINARY LOWER(TRIM(email))=BINARY ${recipient}))) AS suppressed,
      EXISTS(SELECT 1 FROM email_notifications n WHERE n.status='BOUNCED' AND
        (BINARY LOWER(TRIM(n.recipientEmail))=BINARY ${recipient}
          OR n.userId IN (SELECT id FROM marketplace_users WHERE BINARY LOWER(TRIM(email))=BINARY ${recipient}))) AS bounced,
      EXISTS(SELECT 1 FROM email_notifications n WHERE n.emailType='SKIPPER_OUTREACH' AND n.status IN ('PENDING','SENT') AND
        (BINARY LOWER(TRIM(n.recipientEmail))=BINARY ${recipient}
          OR n.userId IN (SELECT id FROM marketplace_users WHERE BINARY LOWER(TRIM(email))=BINARY ${recipient}))) AS contacted
    `);
    const [audit]=await db.execute(sql`SELECT toolName,outputJson FROM executive_agent_audit_logs WHERE id=${config.id} LIMIT 2`);
    const a=row(members),b=row(blocks);
    const total=integer(a.members),pending=integer(a.pending),verified=integer(a.verified);
    const suppressed=integer(b.suppressed),bounced=integer(b.bounced),contacted=integer(b.contacted);
    if (pending>total || verified>pending || [suppressed,bounced,contacted].some(x=>x>1)) throw new Error("Diagnostic unavailable");
    assertCurrent(config,signal);
    return {recipient,registered:total===1,pending:pending===1,verifiedConsent:verified===1,
      campaignEligible:total===1&&pending===1&&verified===1&&!suppressed&&!bounced&&!contacted,
      ambiguousAccount:total>1,suppressed:suppressed===1,bounced:bounced===1,priorOutreach:contacted===1,testStatus:status(audit)};
  },signal);
}
export async function inspectEmailDeliveryDiagnostic(signal:AbortSignal) {
  const c=getEmailDiagnosticConfiguration();if(!c)throw new Error("Diagnostic unavailable");return evidence(c,signal);
}

/** One non-marketing diagnostic to the configured admin-controlled inbox.
 * Independent of campaign consent, NOT a grant or enrollment.
 * Never sends to a suppressed or bounced address. A committed audit intent
 * consumes the inbox's diagnostic even if acceptance is unconfirmed.
 */
export async function sendEmailDeliveryDiagnostic(admin:number,recipient:unknown,reauthorize:()=>Promise<boolean>,signal:AbortSignal):
  Promise<"accepted"|"blocked"|"mailbox_unavailable"|"review_required"> {
  const c=getEmailDiagnosticConfiguration();
  if(!c || recipient!==c.recipient || !Number.isSafeInteger(admin) || admin<=0)return "blocked";
  const allowed=(e:Awaited<ReturnType<typeof evidence>>)=>!e.suppressed&&!e.bounced&&!e.ambiguousAccount;
  const first=await evidence(c,signal);
  if(first.testStatus!=="not_attempted"||!allowed(first))return "blocked";
  const config=getSkipperGoogleConfig(),mailbox=config.mailbox.trim().toLowerCase();
  if(!safeAddress(mailbox))return "mailbox_unavailable";
  const token=await getValidSkipperGoogleAccessToken(signal);
  if(typeof token!=="string"||!token.trim()||/[\x00-\x1f\x7f]/.test(token))return "mailbox_unavailable";
  const sameMailbox=()=>{
    const now=getSkipperGoogleConfig();
    return now.clientId===config.clientId&&now.clientSecret===config.clientSecret&&now.agentId===config.agentId&&now.mailbox===config.mailbox&&now.redirectUri===config.redirectUri;
  };
  if(!await reauthorize())return "blocked";
  assertCurrent(c,signal);
  if(!sameMailbox())return "mailbox_unavailable";
  const before=await evidence(c,signal);
  if(before.testStatus!=="not_attempted"||!allowed(before))return "blocked";
  try{
    const committed=await withSkipperCommercialDb(async db=>{
      const [result]=await db.execute(sql`INSERT INTO executive_agent_audit_logs
        (id,adminUserId,toolName,actionType,targetType,targetId,outputJson,approvalStatus)
        VALUES (${c.id},${admin},${ACTION},'diagnostic_send','diagnostic_inbox',${c.id},${JSON.stringify({state:"intent_recorded"})},'approved')`);
      return (result as unknown as {affectedRows?:number}).affectedRows===1;
    },signal);
    if(!committed)return "review_required";
  }catch{return "review_required";}
  // No provider retry following a durable intent, even on timeout.
  try{
    const last=await evidence(c,signal);
    if(!allowed(last)||last.testStatus!=="review_required"||!await reauthorize()||!sameMailbox())return "review_required";
    assertCurrent(c,signal);
    const raw=Buffer.from(["From: "+mailbox,"To: "+c.recipient,"Subject: SKIPPER email delivery test","MIME-Version: 1.0","Content-Type: text/plain; charset=UTF-8","",
      "This is a one-time email delivery diagnostic requested by the owner of this test inbox. It is not a campaign message. No reply is required."].join("\r\n"),"utf8").toString("base64url");
    const deadline=AbortSignal.any([signal,AbortSignal.timeout(15000)]);
    deadline.throwIfAborted();
    const response=await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send",{
      method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({raw}),redirect:"error",cache:"no-store",signal:deadline
    });
    const receipt=await readSkipperBoundedJson(response,65536,deadline);
    if(!receipt||typeof receipt!=="object"||Array.isArray(receipt))return "review_required";
    const {id,threadId}=receipt as Record<string,unknown>;
    if(typeof id!=="string"||!/^[A-Za-z0-9_-]{1,191}$/.test(id)||typeof threadId!=="string"||!/^[A-Za-z0-9_-]{1,191}$/.test(threadId))return "review_required";
    // Positive provider evidence must be accounted for even if the caller disconnects.
    const updated=await withSkipperCommercialDb(async db=>{
      const [result]=await db.execute(sql`UPDATE executive_agent_audit_logs SET outputJson=${JSON.stringify({state:"accepted"})}
        WHERE id=${c.id} AND adminUserId=${admin} AND toolName=${ACTION} AND BINARY outputJson=BINARY ${JSON.stringify({state:"intent_recorded"})}`);
      return (result as unknown as {affectedRows?:number}).affectedRows===1;
    });
    return updated?"accepted":"review_required";
  }catch{return "review_required";}
}
