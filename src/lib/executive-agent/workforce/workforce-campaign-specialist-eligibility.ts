import "server-only";
import { eq } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import type * as schema from "@/lib/db/schema";
import { aiAgents } from "@/lib/db/schema";
import { skipperWorkforceGovernance } from "./workforce-governance-schema";
import { isWorkforceAgentId } from "./workforce-identity";
import { evaluateWorkforceRuntimeAuthority } from "./workforce-runtime-authority";
import { readWorkforceActivationEvidence } from "./workforce-activation-reader";

type Db = Pick<MySql2Database<typeof schema>,"select">;
const enabled = () => process.env.SKIPPER_CAMPAIGN_SPECIALIST_VERIFICATION_ENABLED === "true";

/** Additional eligibility evidence only. Does not grant runtime access,
 * disclose customer data, invoke agents or replace existing permissions.
 * Caller must resolve the executive from current persisted campaign authority.
 */
export async function verifyCampaignSpecialistEligibility(
  db: Db, adminUserId: number, agentId: string, signal?: AbortSignal, locked = false
) {
  signal?.throwIfAborted();
  if (!enabled() || !Number.isSafeInteger(adminUserId) || adminUserId <= 0 ||
      adminUserId > 2147483647 || !isWorkforceAgentId(agentId)) return null;
  const admin = (process.env.ADMIN_USERNAME ?? "").trim();
  if (!admin) return null;
  function current() {
    signal?.throwIfAborted();
    if (!enabled() || (process.env.ADMIN_USERNAME ?? "").trim() !== admin)
      throw new Error("CAMPAIGN_SPECIALIST_VERIFICATION_UNCONFIRMED");
  }
  const read = () => {
    const query = db.select({
    agentId: aiAgents.id, ownerId: aiAgents.userId,
    governance: {
      agentId: skipperWorkforceGovernance.agentId,
      adminUserId: skipperWorkforceGovernance.adminUserId,
      creationApprovalId: skipperWorkforceGovernance.creationApprovalId,
      activationApprovalId: skipperWorkforceGovernance.activationApprovalId,
      lifecycleStatus: skipperWorkforceGovernance.lifecycleStatus,
      revision: skipperWorkforceGovernance.revision,
    },
  }).from(aiAgents).innerJoin(skipperWorkforceGovernance,
    eq(aiAgents.id,skipperWorkforceGovernance.agentId))
    .where(eq(aiAgents.id,agentId)).limit(2);
    return locked ? query.for("update") : query;
  };
  current();
  const rows = await read();
  current();
  if (rows.length !== 1) return null;
  const row = rows[0];
  if (row.agentId !== agentId || row.ownerId !== adminUserId) return null;
  const g = Object.freeze({...row.governance});
  const lifecycle = evaluateWorkforceRuntimeAuthority({agentId,adminUserId},{kind:"governed",record:g});
  if (lifecycle.decision !== "allow-governed-lifecycle") return null;
  const evidence = await readWorkforceActivationEvidence(db,g,locked);
  current();
  if (evidence.verified !== true || evidence.reason !== "activation-evidence-verified") return null;
  const confirmed = await read();
  current();
  if (confirmed.length !== 1 || confirmed[0].agentId !== agentId ||
      confirmed[0].ownerId !== adminUserId ||
      !Object.entries(g).every(([k,v])=>Object.getOwnPropertyDescriptor(confirmed[0].governance,k)?.value === v)) return null;
  return Object.freeze({agentId,adminUserId,revision:g.revision,
    creationApprovalId:g.creationApprovalId,activationApprovalId:g.activationApprovalId,activationEvidenceVerified:true as const,
    lifecycleVerified:true as const,executionAuthorized:false as const,
    customerDataAccessAuthorized:false as const,delegationAuthorized:false as const,
    transmissionAuthorized:false as const});
}
