import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { trusts } from "@/lib/db/schema";
import { getAuthedUserId } from "@/lib/api/auth";
import { getExecutiveAdminUserId } from "@/lib/admin/get-executive-admin-user-id";
import { assembleSkipperDraftInstruments } from "@/lib/jarva/skipper-draft-instruments";
import { TrustDelegationSchema } from "@/lib/skipper/trust-delegation";
import { POST as applyIntake } from "@/app/api/jarva/trust-intake/apply/route";
import { POST as createTrust } from "@/app/api/trusts/route";
import { POST as buildReviewPacket } from "@/app/api/jarva/trust-intake/review-packet/route";

export async function POST(req: NextRequest) {
  const userId = await getAuthedUserId();
  if (!userId) return NextResponse.json({error:"Unauthorized"}, {status:401});
  const adminId = await getExecutiveAdminUserId(req);
  if (!adminId || adminId !== userId) return NextResponse.json({error:"Forbidden"}, {status:403});
  const raw = await req.json().catch(() => null);
  const wantsNew = raw?.trustId === "new";
  const parsed = TrustDelegationSchema.safeParse(wantsNew ? {...raw, trustId:"00000000-0000-4000-8000-000000000000"} : raw);
  if (!parsed.success) return NextResponse.json({
    status:"needs_input",
    questions: parsed.error.issues.map(issue => ({field:issue.path.join("."), message:issue.message})),
  }, {status:422});
  const assignment = parsed.data;
  if (wantsNew) {
    const created = await createTrust(new NextRequest(req.url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({source:"wizard"})}));
    if (!created.ok) return created;
    const record = await created.json();
    assignment.trustId = record.trustId;
  }
  const db = await getDb();
  const owned = await db.select({id:trusts.id}).from(trusts)
    .where(and(eq(trusts.id,assignment.trustId),eq(trusts.userId,userId))).limit(1);
  if (!owned.length) return NextResponse.json({error:"Trust not found"}, {status:404});
  const intake = {...assignment.intake, collectedByUserId:userId, collectedAt:new Date().toISOString()};
  const response = await buildReviewPacket(new NextRequest(req.url,{
    method:"POST", headers:{"content-type":"application/json"},
    body:JSON.stringify({trustId:assignment.trustId,intake}),
  }));
  if (!response.ok) return NextResponse.json({error:"Review packet unavailable",trustId:assignment.trustId},{status:response.status});
  const review = await response.json();
  const applied = await applyIntake(new NextRequest(req.url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({trustId:assignment.trustId,intake,force:false,syncTrustRecords:true})}));
  const workspace = await applied.json();
  if (!applied.ok) return NextResponse.json({status:"workspace_blocked",trustId:assignment.trustId,error:workspace.error,readiness:workspace.readiness},{status:applied.status});
  return NextResponse.json({
    status:"draft_workspace_ready",
    department:"JARVA",
    trustId:assignment.trustId,
    review,
    proposedDocuments: assembleSkipperDraftInstruments(assignment),
    workspace: {draftId:workspace.draftId,version:workspace.version,trustRecordsSynced:workspace.trustRecordsSynced},
    pending:["Jurisdiction-specific instrument completion","Certificate rendering","Certificate asset authorization","Jurisdiction-specific legal review"],
    // The extra delegation fields are not yet mapped to the instrument generator.
    // Do not represent this review packet as a completed trust.
    draftOnly:true,
  }, {headers:{"Cache-Control":"no-store"}});
}
