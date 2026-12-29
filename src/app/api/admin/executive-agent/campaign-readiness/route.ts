import { NextRequest, NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { getExecutiveAdminUserId } from "@/lib/admin/get-executive-admin-user-id";
import { withSkipperCommercialDb } from "@/lib/executive-agent/skipper-commercial-db";
import { isSkipperCommercialProviderConfigured, invokeSkipperCommercialAi } from "@/lib/executive-agent/skipper-commercial-ai-provider";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;
const expected = [
  "marketplace_users",
  "email_notifications",
  "executive_agent_audit_logs",
  "executive_agent_approvals",
  "skipper_autonomous_correspondence_authorizations",
  "skipper_autonomous_correspondence_enrollments",
  "skipper_automatic_correspondence_authorizations",
  "skipper_correspondence_preferences",
  "skipper_correspondence_sync_reservations",
  "skipper_email_verifications",
  "skipper_governance_requests",
  "skipper_registration_outreach_queue",
  "skipper_commercial_scheduler_lock",
  "skipper_commercial_scheduler_runs",
  "skipper_incoming_correspondence",
  "skipper_incoming_reply_queue",
  "skipper_workforce_governance",
  "skipper_workforce_identity",
  "skipper_workforce_principals",
  "skipper_campaign_scopes",
  "skipper_campaign_authority_bindings",
  "skipper_campaign_recipients",
  "skipper_campaign_recipient_snapshots",
  "skipper_campaign_transmission_attempts",
  "skipper_campaign_recovery_journal",
  "skipper_incoming_message_ownership",
  "skipper_campaign_incoming_correspondence",
  "skipper_campaign_incoming_scan_checkpoints",
  "skipper_campaign_reply_queue",
  "skipper_campaign_reply_attempts"
] as const;
function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: {"Cache-Control":"private, no-store"} });
}

/** Admin-only, fixed metadata inspection; never retrieves recipient records,
 * credentials, or correspondence and cannot authorize or execute a campaign. */
export async function GET(req: NextRequest) {
  if (await getExecutiveAdminUserId(req) == null) return reply({error:"Unauthorized"},401);
  if (process.env.VERCEL_ENV !== "production" ||
      process.env.SKIPPER_REGISTRATION_CONSENT_ONLY_ENABLED !== "true" ||
      process.env.SKIPPER_CAMPAIGN_VALIDATION_MODE !== undefined ||
      process.env.SKIPPER_CAMPAIGN_VALIDATION_DATABASE_URL !== undefined) return reply({error:"Production consent campaign unavailable"},503);
  const configured = isSkipperCommercialProviderConfigured();
  try {
    const inventory = await withSkipperCommercialDb(async db => {
      const [identity] = await db.execute(sql`SELECT DATABASE() AS db`);
      if (!Array.isArray(identity) || identity.length !== 1 || (identity[0] as {db?:unknown}).db !== "hero-market") {
        throw new Error("Database identity unavailable");
      }
      const [tableRows] = await db.execute(sql`
        SELECT TABLE_NAME AS name FROM INFORMATION_SCHEMA.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'
          AND TABLE_NAME IN (${sql.join(expected.map(name=>sql`${name}`),sql`, `)})
      `);
      if (!Array.isArray(tableRows)) throw new Error("Inventory unavailable");
      const visible = new Set(tableRows.map(row=>(row as {name?:unknown}).name));
      const missingTables = expected.filter(name=>!visible.has(name));
      const [columnRows] = await db.execute(sql`
        SELECT TABLE_NAME AS tableName, COLUMN_NAME AS columnName
        FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME IN ('skipper_autonomous_correspondence_authorizations',
            'skipper_registration_outreach_queue','skipper_campaign_scopes')
      `);
      if (!Array.isArray(columnRows)) throw new Error("Column inventory unavailable");
      const columns = new Set(columnRows.map(row=>{
        const r = row as {tableName?:unknown;columnName?:unknown};
        return String(r.tableName) + "." + String(r.columnName);
      }));
      const missingColumns = [
        "skipper_autonomous_correspondence_authorizations.authorityKind",
        "skipper_registration_outreach_queue.campaignRequestId",
        "skipper_registration_outreach_queue.campaignRunId",
        "skipper_campaign_scopes.specialistConsultationEnabled"
      ].filter(name=>!columns.has(name));
      let activeCampaignCount: number | null = null;
      if (!missingColumns.includes("skipper_autonomous_correspondence_authorizations.authorityKind")) {
        const [active] = await db.execute(sql`
          SELECT COUNT(*) AS count FROM skipper_autonomous_correspondence_authorizations
          WHERE authorityKind='campaign' AND revokedAt IS NULL AND suspendedAt IS NULL
            AND authorizedAt<=UTC_TIMESTAMP() AND expiresAt>UTC_TIMESTAMP()
        `);
        if (!Array.isArray(active) || active.length!==1) throw new Error("Authority inventory unavailable");
        const count=Number((active[0] as {count?:unknown}).count);
        if (!Number.isSafeInteger(count) || count<0) throw new Error("Authority inventory unavailable");
        activeCampaignCount=count;
      }
      return {databaseVerified:true,missingTables,missingColumns,activeCampaignCount};
    },req.signal);
    let providerProbe: "not_requested" | "passed" | "failed" = "not_requested";
    if (req.nextUrl.searchParams.get("provider")==="1") {
      try {
        const response = await invokeSkipperCommercialAi([
          {role:"system",content:"Return only the word READY."},
          {role:"user",content:"Synthetic connectivity check. No real correspondence."}
        ],req.signal);
        providerProbe = response?.trim() === "READY" ? "passed" : "failed";
      } catch { providerProbe = "failed"; }
    }
    return reply({...inventory,providerConfigured:configured,providerProbe,
      campaignExecutionEnabled:process.env.SKIPPER_PENDING_CAMPAIGN_EXECUTION_ENABLED==="true"});
  } catch {return reply({error:"Campaign readiness unavailable",providerConfigured:configured},503);}
}
