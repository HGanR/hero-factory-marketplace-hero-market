import "server-only";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import type * as schema from "@/lib/db/schema";
import { withSkipperCommercialDb } from "../skipper-commercial-db";
import { parseSkipperDatabaseInteger } from "../skipper-database-integer";
import { isSkipperAuthorityGeneration } from "../skipper-authority-generation";
import { isWorkforceAgentId } from "./workforce-identity";
import { WorkforceAgentCreationPayloadSchema } from "./workforce-creation-schema";
import { buildWorkforceAgentDraft } from "./workforce-agent-design";
import { WORKFORCE_CREATION_ACTION, WORKFORCE_CREATION_TARGET } from "./workforce-creation-proposal";
import { verifyCampaignSpecialistEligibility } from "./workforce-campaign-specialist-eligibility";

const topics = [
  ["trust_education", /\b(trusts?|trustees?|estate|fiduciar\w*|inheritance)\b/i],
  ["business_services", /\b(business|commercial|company|accounting|revenue|finance|bookkeeping|corporation|llc)\b/i],
  ["platform_support", /\b(platform|website|technical|technology|avatar|studio|wallet|nft|software|login)\b/i],
  ["membership_support", /\b(membership|members?|registration|register|onboarding|community|account|enrollment)\b/i],
  ["general_support", /\b(support|receptionist|concierge|help|service|customer)\b/i],
] as const;
export type CampaignSpecialistTopic = typeof topics[number][0];

/** Only a fixed vocabulary leaves the correspondence boundary.
 * Never use a sender-mentioned agent name, URL, ID, or model routing command. */
export function classifyCampaignSpecialistTopic(subject: string, body: string): CampaignSpecialistTopic {
  const text = subject.slice(0,998) + "\n" + body.slice(0,16000);
  return topics.find(([,pattern])=>pattern.test(text))?.[0] ?? "general_support";
}

function reject(): never { throw new Error("CAMPAIGN_SPECIALIST_PROFILE_UNCONFIRMED"); }

type Profile = Readonly<{
  agentId:string; revision:number; activationApprovalId:string; creationApprovalId:string;
  profileDigest:string; role:string; purpose:string; duties:readonly string[];
}>;

/** Resolve an executive-owned approved design, not the agent's mutable
 * tools, prompt configuration, workspace, model or credentials. Active
 * lifecycle and original activation approval are independently verified.
 * At most 64 candidates; overflow or no eligible match requires review. */
export async function selectCampaignSpecialistProfile(
  adminUserId: number, topic: CampaignSpecialistTopic, signal: AbortSignal
): Promise<Profile> {
  signal.throwIfAborted();
  if (!topics.some(([key])=>key===topic) || !Number.isSafeInteger(adminUserId) || adminUserId <= 0 || adminUserId > 2147483647) return reject();
  return withSkipperCommercialDb(db=>readProfile(db,adminUserId,topic,signal,false),signal);
}

/** Caller must own the active reply dispatch transaction. Re-read and lock
 * the selected design plus lifecycle/activation evidence before provider I/O. */
export async function selectLockedCampaignSpecialistProfile(
  tx:Pick<MySql2Database<typeof schema>,"execute"|"select">,
  adminUserId:number,topic:CampaignSpecialistTopic,signal:AbortSignal
):Promise<Profile> {
  return readProfile(tx,adminUserId,topic,signal,true);
}

async function readProfile(
  db:Pick<MySql2Database<typeof schema>,"execute"|"select">,
  adminUserId:number,topic:CampaignSpecialistTopic,signal:AbortSignal,locked:boolean
):Promise<Profile> {
  signal.throwIfAborted();
  const pattern = topics.find(([key])=>key===topic)?.[1];
  if (!pattern || !Number.isSafeInteger(adminUserId) || adminUserId <= 0 || adminUserId > 2147483647) return reject();
    const query = sql`
      SELECT a.id AS agentId, a.userId AS ownerId, a.name, a.description, a.agentRuntimeType,
        CASE WHEN OCTET_LENGTH(a.systemPrompt) <= 16384 THEN a.systemPrompt ELSE NULL END AS designPrompt,
        g.adminUserId, g.revision, g.creationApprovalId, g.activationApprovalId, g.lifecycleStatus,
        p.id AS approvalId, p.adminUserId AS approvalOwner, p.proposedAction, p.targetType, p.targetId,
        p.status AS approvalStatus, p.createdAt AS approvalCreatedAt, p.executedAt,
        CASE WHEN OCTET_LENGTH(p.payloadJson) <= 16384 THEN p.payloadJson ELSE NULL END AS payloadJson
      FROM ai_agents a
      INNER JOIN skipper_workforce_governance g ON BINARY g.agentId = BINARY a.id
      INNER JOIN executive_agent_approvals p ON BINARY p.id = BINARY g.creationApprovalId
      WHERE a.userId = ${adminUserId} AND g.adminUserId = ${adminUserId}
        AND g.lifecycleStatus = 'active' AND p.adminUserId = ${adminUserId}
        AND p.proposedAction = ${WORKFORCE_CREATION_ACTION} AND p.targetType = ${WORKFORCE_CREATION_TARGET}
        AND p.targetId IS NULL AND p.status = 'executed'
        AND p.executedAt >= p.createdAt AND p.executedAt <= UTC_TIMESTAMP(6)
      ORDER BY BINARY a.id ASC LIMIT 65
    `;
    const [rows] = await db.execute(locked ? sql`${query} FOR UPDATE` : query);
    signal.throwIfAborted();
    if (!Array.isArray(rows) || rows.length > 64) return reject();
    let previous = "";
    for (const raw of rows) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return reject();
      const row = raw as Record<string,unknown>;
      const id = row.agentId;
      if (!isWorkforceAgentId(id) || id <= previous ||
          parseSkipperDatabaseInteger(row.ownerId) !== adminUserId ||
          parseSkipperDatabaseInteger(row.adminUserId) !== adminUserId ||
          parseSkipperDatabaseInteger(row.approvalOwner) !== adminUserId ||
          row.lifecycleStatus !== "active" || row.approvalStatus !== "executed" ||
          row.proposedAction !== WORKFORCE_CREATION_ACTION || row.targetType !== WORKFORCE_CREATION_TARGET ||
          row.targetId !== null || !(row.executedAt instanceof Date) || !(row.approvalCreatedAt instanceof Date) ||
          !Number.isFinite(row.executedAt.getTime()) || !Number.isFinite(row.approvalCreatedAt.getTime()) ||
          row.executedAt.getTime() < row.approvalCreatedAt.getTime() ||
          !isSkipperAuthorityGeneration(row.creationApprovalId) ||
          !isSkipperAuthorityGeneration(row.activationApprovalId) ||
          row.approvalId !== row.creationApprovalId ||
          typeof row.payloadJson !== "string" || Buffer.byteLength(row.payloadJson,"utf8") > 16384) return reject();
      previous = id;
      let rawPayload: unknown;
      try { rawPayload = JSON.parse(row.payloadJson); } catch { return reject(); }
      const payload = WorkforceAgentCreationPayloadSchema.safeParse(rawPayload);
      if (!payload.success) return reject();
      const design = payload.data.design;
      const draft = buildWorkforceAgentDraft(design);
      if (row.name !== draft.name || row.description !== draft.description ||
          row.designPrompt !== draft.systemPrompt || row.agentRuntimeType !== draft.agentRuntimeType) return reject();
      // Role relevance is selected locally from the approved design only.
      if (!pattern.test(design.role + "\n" + design.purpose)) continue;
      const eligibility = await verifyCampaignSpecialistEligibility(db,adminUserId,id,signal,locked);
      signal.throwIfAborted();
      if (!eligibility || !Object.isFrozen(eligibility) || eligibility.agentId !== id ||
          eligibility.adminUserId !== adminUserId || eligibility.revision !== parseSkipperDatabaseInteger(row.revision) ||
          eligibility.creationApprovalId !== row.creationApprovalId ||
          eligibility.activationApprovalId !== row.activationApprovalId ||
          eligibility.lifecycleVerified !== true || eligibility.activationEvidenceVerified !== true ||
          eligibility.executionAuthorized !== false || eligibility.customerDataAccessAuthorized !== false ||
          eligibility.delegationAuthorized !== false || eligibility.transmissionAuthorized !== false) return reject();
      return Object.freeze({agentId:id,revision:eligibility.revision,
        creationApprovalId:row.creationApprovalId,activationApprovalId:row.activationApprovalId,
        profileDigest:createHash("sha256").update(JSON.stringify(design),"utf8").digest("hex"),
        role:design.role,purpose:design.purpose,duties:Object.freeze([...design.duties])});
    }
    return reject();
}
