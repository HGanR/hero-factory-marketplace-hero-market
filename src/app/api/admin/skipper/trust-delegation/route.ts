import { checkVaultAccess } from "@/lib/skipper/vault-access";
import { searchPrivateClients } from "@/lib/skipper/crm-vault-reader";
import { NextRequest, NextResponse } from "next/server";
import { and, eq, desc, sql } from "drizzle-orm";
import { issueJarvaGrant, verifyJarvaGrant } from "@/lib/skipper/vault-delegation";
import { insertAuditLog } from "@/lib/audit";
import { authorizeVault } from "@/lib/skipper/privacy-vault-authorization";
import { getDb } from "@/lib/db";
import { trusts, trustControls, trustDrafts, executiveDepartmentMessages, clients } from "@/lib/db/schema";
import { createHash, randomUUID } from "node:crypto";
import { getAuthedUserId } from "@/lib/api/auth";
import { getExecutiveAdminUserId } from "@/lib/admin/get-executive-admin-user-id";
import { assembleSkipperDraftInstruments } from "@/lib/jarva/skipper-draft-instruments";
import { resolveDraftCertificateAsset } from "@/lib/jarva/authorized-certificate-assets";
import { mergeIntakeIntoSmartTrustDraft } from "@/lib/jarva/jarva-trust-orchestrator";
import { assertVaultReady, sealPrivatePackage, openPrivatePackage } from "@/lib/skipper/privacy-vault";
import { TrustDelegationSchema } from "@/lib/skipper/trust-delegation";
import { POST as buildReviewPacket } from "@/app/api/jarva/trust-intake/review-packet/route";

// Owner-scoped retrieval of an immutable proposed document package.
export async function GET(req: NextRequest) {
  const userId = await getAuthedUserId();
  if (!userId || !authorizeVault({kind:"human",userId,executiveAdminId:await getExecutiveAdminUserId(req)},req.nextUrl.searchParams.has("clientSearch")?"client:lookup":"package:read",userId))
    return NextResponse.json({error:"Forbidden"},{status:403});
  const vaultDenial=await checkVaultAccess(req,userId);
  if(vaultDenial)return vaultDenial;
  const search = req.nextUrl.searchParams.get("clientSearch");
  if (search !== null) {
    const name = search.trim();
    if (name.length < 2 || name.length > 120) return NextResponse.json({error:"Enter a client name"},{status:400});
    try {
      const matches=await searchPrivateClients({userId,executiveAdminId:userId,name});
      return NextResponse.json({matches},{headers:{"Cache-Control":"private, no-store"}});
    } catch {
      return NextResponse.json({error:"Protected client lookup unavailable"},{status:503,headers:{"Cache-Control":"private, no-store"}});
    }
  }
  const packageId = req.nextUrl.searchParams.get("packageId");
  if (!packageId || !/^[0-9a-f-]{36}$/i.test(packageId))
    return NextResponse.json({error:"Invalid package ID"},{status:400});
  const db = await getDb();
  const [row] = await db.select({payload:trustDrafts.payloadJson,trustId:trustDrafts.trustId})
    .from(trustDrafts).innerJoin(trusts,eq(trustDrafts.trustId,trusts.id))
    .where(and(eq(trustDrafts.id,packageId),eq(trustDrafts.draftType,"skipper-jarva-review-package"),eq(trusts.userId,userId))).limit(1);
  if (!row) return NextResponse.json({error:"Package not found"},{status:404});
  const decisions = await db.select({id:trustDrafts.id,payload:trustDrafts.payloadJson}).from(trustDrafts)
    .where(and(eq(trustDrafts.trustId,row.trustId),eq(trustDrafts.draftType,"skipper-jarva-review-decision")))
    .orderBy(desc(trustDrafts.createdAt));
  const reviewHistory = decisions.flatMap(d => {
    try { const v = openPrivatePackage(d.payload,userId,d.id); return v.packageId === packageId ? [v] : []; } catch { return []; }
  });
  const {assignment: _privateAssignment, ...publicPackage} = openPrivatePackage(row.payload,userId,packageId);
  await insertAuditLog(db,{actorUserId:userId,action:"skipper_vault_package_read",entityType:"trust",entityId:row.trustId,metadata:{packageId}});
  const design = publicPackage.proposedDocuments?.certificateDesign;
  const certificateAssets: {seal?:string;watermark?:string} = {};
  for (const kind of ["seal","watermark"] as const) {
    const ref = design?.[kind === "seal" ? "sealAssetRef" : "watermarkAssetRef"];
    if (typeof ref === "string") {
      const image = await resolveDraftCertificateAsset(req,userId,kind,ref).catch(()=>null);
      if (image) certificateAssets[kind] = image;
    }
  }
  return NextResponse.json({...publicPackage,reviewHistory,certificateAssets},{headers:{"Cache-Control":"private, no-store"}});
}

export async function POST(req: NextRequest) {
  const userId = await getAuthedUserId();
  if (!userId) return NextResponse.json({error:"Unauthorized"}, {status:401});
  const adminId = await getExecutiveAdminUserId(req);
  if (!authorizeVault({kind:"human",userId,executiveAdminId:adminId},"package:generate",userId)) return NextResponse.json({error:"Forbidden"}, {status:403});
  const vaultDenial=await checkVaultAccess(req,userId);
  if(vaultDenial)return vaultDenial;
  try { assertVaultReady(); } catch { return NextResponse.json({error:"Privacy vault unavailable; no trust data was stored"},{status:503}); }
  let raw = await req.json().catch(() => null);
  let parentPackageId: string | null = null;
  let revisionClaimId: string | null = null;
  if (raw?.parentPackageId) {
    const parentId = raw.parentPackageId;
    const decisionId = raw.revisionDecisionId;
    if (typeof parentId !== "string" || typeof decisionId !== "string" || !/^[0-9a-f-]{36}$/i.test(parentId) || !/^[0-9a-f-]{36}$/i.test(decisionId))
      return NextResponse.json({error:"Invalid revision reference"},{status:400});
    const db = await getDb();
    const [parent] = await db.select({payload:trustDrafts.payloadJson,trustId:trustDrafts.trustId}).from(trustDrafts)
      .innerJoin(trusts,eq(trustDrafts.trustId,trusts.id))
      .where(and(eq(trustDrafts.id,parentId),eq(trustDrafts.draftType,"skipper-jarva-review-package"),eq(trusts.userId,userId))).limit(1);
    if (!parent) return NextResponse.json({error:"Package not found"},{status:404});
    const [decision] = await db.select({id:trustDrafts.id,payload:trustDrafts.payloadJson}).from(trustDrafts)
      .where(and(eq(trustDrafts.id,decisionId),eq(trustDrafts.trustId,parent.trustId),eq(trustDrafts.draftType,"skipper-jarva-review-decision"))).limit(1);
    const record = decision ? openPrivatePackage(decision.payload,userId,decisionId) : null;
    if (record?.decision !== "request_revision" || record.packageId !== parentId || record.reviewerUserId !== userId)
      return NextResponse.json({error:"Revision request required"},{status:409});
    const previous = openPrivatePackage(parent.payload,userId,parentId).assignment;
    if (!previous) return NextResponse.json({error:"Legacy package requires a new assignment"},{status:409});
    const changes = raw.changes;
    // A conversational request is never silently converted into legal terms.
    // The client must explicitly confirm the proposed replacement fields.
    if (raw.confirmedRevision !== true)
      return NextResponse.json({error:"Confirm proposed revision fields before generation"},{status:422});
    if (!changes || typeof changes !== "object" || Array.isArray(changes) || !Object.keys(changes).length)
      return NextResponse.json({error:"Explicit structured revision changes required"},{status:422});
    const allowed = ["revocability","purpose","intake","trusteePowers","distributionTerms","amendmentAndTerminationTerms","incapacityAndSuccessionTerms","certificateOfTrust","beneficialInterest","certificateDesign"];
    if (Object.keys(changes).some(key=>!allowed.includes(key)))
      return NextResponse.json({error:"Unsupported revision field"},{status:400});
    raw = {...previous,...changes,trustId:parent.trustId,intake:{...previous.intake,...changes.intake}};
    if (changes.certificateDesign) {
      if (!previous.certificateDesign || typeof changes.certificateDesign !== "object" || Array.isArray(changes.certificateDesign))
        return NextResponse.json({error:"Existing certificate design required for asset revision"},{status:422});
      const merged = {...previous.certificateDesign,...changes.certificateDesign};
      for (const key of ["sealAssetRef","watermarkAssetRef"]) if (merged[key] === null) delete merged[key];
      raw.certificateDesign = merged;
    }
    parentPackageId = parentId;
    revisionClaimId = createHash("sha256").update(JSON.stringify(["revision-claim-v1",userId,parentId,decisionId])).digest("hex").slice(0,32).replace(/^(........)(....)(....)(....)(............)$/,"$1-$2-$3-$4-$5");
  }
  const wantsNew = raw?.trustId === "new";
  const parsed = TrustDelegationSchema.safeParse(wantsNew ? {...raw, trustId:"00000000-0000-4000-8000-000000000000"} : raw);
  if (!parsed.success) return NextResponse.json({
    status:"needs_input",
    questions: parsed.error.issues.map(issue => ({field:issue.path.join("."), message:issue.message})),
  }, {status:422});
  const assignment = parsed.data;
  const design = assignment.certificateDesign;
  if (design && [design.qrAssetRef,design.barcodeAssetRef,design.noticeQrAssetRef,design.assetAddressUrl].some(Boolean))
    return NextResponse.json({status:"asset_authorization_required",error:"Existing verification codes and external URLs cannot be reused in draft specimens."},{status:422});
  for (const kind of ["seal","watermark"] as const) {
    const ref = design?.[kind === "seal" ? "sealAssetRef" : "watermarkAssetRef"];
    if (ref && !await resolveDraftCertificateAsset(req,userId,kind,ref).catch(()=>null))
      return NextResponse.json({status:"asset_authorization_required",error:"Requested certificate image is unavailable or unauthorized."},{status:422});
  }
  if (assignment.clientId) {
    const db = await getDb();
    const [client] = await db.select({id:clients.id}).from(clients).where(and(eq(clients.id,assignment.clientId),eq(clients.userId,userId),eq(clients.status,"active"))).limit(1);
    if (!client) return NextResponse.json({error:"Client not found or not authorized"},{status:404});
  }
  if (wantsNew) {
    const trustId = createHash("sha256").update(JSON.stringify(["skipper-workspace-v1",userId,assignment])).digest("hex").slice(0,32).replace(/^(........)(....)(....)(....)(............)$/,"$1-$2-$3-$4-$5");
    const db = await getDb();
    const [existing] = await db.select({id:trusts.id}).from(trusts).where(and(eq(trusts.id,trustId),eq(trusts.userId,userId))).limit(1);
    if (!existing) await db.transaction(async tx => {
      await tx.execute(sql`INSERT INTO trusts (id, userId, status, source, clientId, name, governanceDocs) VALUES (${trustId}, ${userId}, ${"draft"}, ${"wizard"}, ${assignment.clientId??null}, ${assignment.intake.trustName}, JSON_ARRAY())`);
      await tx.insert(trustControls).values({id:randomUUID(),trustId,securitiesEnabled:false,requireCounselApproval:true,requireTrusteeApproval:true});
    });
    assignment.trustId = trustId;
  }
  const db = await getDb();
  const owned = await db.select({id:trusts.id}).from(trusts)
    .where(and(eq(trusts.id,assignment.trustId),eq(trusts.userId,userId))).limit(1);
  if (!owned.length) return NextResponse.json({error:"Trust not found"}, {status:404});
  if (revisionClaimId) {
    try {
      await db.insert(trustDrafts).values({id:revisionClaimId,trustId:assignment.trustId,draftType:"skipper-jarva-revision-claim",schemaVersion:1,version:1,payloadJson:JSON.stringify({parentPackageId,status:"claimed",claimedAt:new Date().toISOString()})});
    } catch {
      return NextResponse.json({error:"Revision already claimed or claim storage unavailable. Inspect the existing workspace before retrying.",status:"revision_claim_blocked"},{status:409});
    }
  }
  try {
    const assignmentId=createHash("sha256").update(JSON.stringify(assignment)).digest("hex");
    const expected={ownerId:userId,workspaceId:assignment.trustId,assignmentId};
    const grant=verifyJarvaGrant(issueJarvaGrant({userId,executiveAdminId:adminId,workspaceId:assignment.trustId,assignmentId}),expected);
    await db.transaction(async tx=>{
      await tx.insert(trustDrafts).values({id:grant.jti,trustId:assignment.trustId,draftType:"skipper-vault-delegation-claim",schemaVersion:1,version:1,payloadJson:JSON.stringify({agent:grant.agent,scope:grant.scope,expiresAt:grant.exp})});
      await insertAuditLog(tx,{actorUserId:userId,action:"skipper_jarva_delegation_consumed",entityType:"trust",entityId:assignment.trustId,metadata:{grantId:grant.jti,scope:grant.scope}});
    });
  } catch {
    return NextResponse.json({error:"Secure delegation unavailable"},{status:503,headers:{"Cache-Control":"no-store"}});
  }
  const intake = {...assignment.intake, collectedByUserId:userId, collectedAt:new Date().toISOString()};
  const response = await buildReviewPacket(new NextRequest(req.url,{
    method:"POST", headers:{"content-type":"application/json"},
    body:JSON.stringify({trustId:assignment.trustId,intake}),
  }));
  if (!response.ok) return NextResponse.json({error:"Review packet unavailable",trustId:assignment.trustId},{status:response.status});
  const review = await response.json();
  // Draft review delivery does not depend on the full Smart Trust schema migration.
  // Synchronization is explicitly deferred, not represented as successful.
  const workspace = {draftId:null as string|null,version:1,trustRecordsSynced:false};
  const [existingSmart] = await db.select({payload:trustDrafts.payloadJson,version:trustDrafts.version}).from(trustDrafts).where(and(eq(trustDrafts.trustId,assignment.trustId),eq(trustDrafts.draftType,"skipper-private-smart-trust-draft"))).orderBy(desc(trustDrafts.version)).limit(1);
  const priorDraft = existingSmart ? openPrivatePackage(existingSmart.payload,userId,assignment.trustId+":smart-draft").draft : null;
  const draft = mergeIntakeIntoSmartTrustDraft(priorDraft,intake);
  const smartPayload = sealPrivatePackage({draft,schemaVersion:1,meta:{source:"skipper_jarva",clientId:assignment.clientId??null}},userId,assignment.trustId+":smart-draft");
  if (Buffer.byteLength(smartPayload,"utf8")>60000) return NextResponse.json({error:"Smart Trust draft too large",trustId:assignment.trustId},{status:413});
  workspace.draftId=randomUUID();
  workspace.version=(existingSmart?.version??0)+1;
  await db.insert(trustDrafts).values({id:workspace.draftId,trustId:assignment.trustId,draftType:"skipper-private-smart-trust-draft",schemaVersion:1,version:workspace.version,payloadJson:smartPayload});
  // Only a non-confidential review notification belongs in the shared executive inbox.
  // Draft text and personal data remain in the ownership-checked workspace.
  const notificationKey = createHash("sha256")
    .update(JSON.stringify([userId, assignment.trustId, assignment, parentPackageId]))
    .digest("hex").slice(0, 32);
  const inboxId = notificationKey.replace(/^(........)(....)(....)(....)(............)$/, "$1-$2-$3-$4-$5");
  const proposedDocuments = assembleSkipperDraftInstruments(assignment);
  const packageId = createHash("sha256").update("package:"+inboxId).digest("hex").slice(0,32)
    .replace(/^(........)(....)(....)(....)(............)$/, "$1-$2-$3-$4-$5");
  const payload = sealPrivatePackage({packageId,clientId:assignment.clientId??null,workspaceId:assignment.trustId,trustId:assignment.trustId,draftId:workspace.draftId,version:workspace.version,draftOnly:true,reviewRequired:true,review,proposedDocuments,assignment,parentPackageId},userId,packageId);
  // Existing MySQL TEXT column is limited to 65,535 bytes.
  if (Buffer.byteLength(payload,"utf8") > 60000)
    return NextResponse.json({status:"package_too_large",trustId:assignment.trustId,draftId:workspace.draftId},{status:413});
  try {
    await db.insert(trustDrafts).values({id:packageId,trustId:assignment.trustId,draftType:"skipper-jarva-review-package",schemaVersion:1,version:workspace.version,payloadJson:payload})
      .onDuplicateKeyUpdate({set:{id:packageId}});
  } catch {
    return NextResponse.json({status:"package_persistence_failed",trustId:assignment.trustId,draftId:workspace.draftId},{status:503});
  }
  let inboxDelivered = false;
  try {
    await db.insert(executiveDepartmentMessages).values({
      id: inboxId,
      kind: "executive_to_user",
      fromAdminUserId: userId,
      fromMarketplaceUserId: null,
      toMarketplaceUserId: userId,
      bodyText: "JARVA: A proposed trust draft package is ready for review. Open this Executive Inbox review package to inspect the draft. Smart Trust synchronization is pending. No instrument has been executed or issued.",
      metadataJson: JSON.stringify({ source: "jarva", packageId, draftOnly: true, reviewRequired: true }),
      attachmentsJson: null,
    }).onDuplicateKeyUpdate({ set: { id: inboxId } });
    inboxDelivered = true;
  } catch {
    // Do not claim delivery or undo an already persisted workspace.
    // A delivery failure is surfaced separately from draft creation.
  }
  return NextResponse.json({
    inbox: { status: inboxDelivered ? "review_notification_delivered" : "delivery_failed", messageId: inboxDelivered ? inboxId : null },
    status:"draft_package_ready",
    department:"JARVA",
    clientId:assignment.clientId??null,
    workspaceId:assignment.trustId,
    trustId:assignment.trustId,
    review,
    proposedDocuments,
    packageId,
    parentPackageId,
    packageUrl: `/api/admin/skipper/trust-delegation?packageId=${packageId}`,
    workspace: {draftId:workspace.draftId,version:workspace.version,trustRecordsSynced:workspace.trustRecordsSynced},
    pending:["Authorized private workspace reader integration","Smart Trust workspace synchronization","Jurisdiction-specific instrument completion","Certificate rendering","Certificate asset authorization","Jurisdiction-specific legal review"],
    // The extra delegation fields are not yet mapped to the instrument generator.
    // Do not represent this review packet as a completed trust.
    draftOnly:true,
  }, {headers:{"Cache-Control":"no-store"}});
}


// Review decisions are append-only records, never execution instructions.
export async function PATCH(req: NextRequest) {
  const userId = await getAuthedUserId();
  if (!userId || !authorizeVault({kind:"human",userId,executiveAdminId:await getExecutiveAdminUserId(req)},"package:review",userId))
    return NextResponse.json({error:"Forbidden"},{status:403});
  const vaultDenial=await checkVaultAccess(req,userId);
  if(vaultDenial)return vaultDenial;
  const body = await req.json().catch(() => null);
  if (!body || typeof body.packageId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.packageId) ||
      !["approve_draft","request_revision"].includes(body.decision) ||
      typeof body.note !== "string" || body.note.length > 4000 ||
      (body.decision === "request_revision" && !body.note.trim()))
    return NextResponse.json({error:"Invalid review decision"},{status:400});
  const db = await getDb();
  const [row] = await db.select({trustId:trustDrafts.trustId,version:trustDrafts.version})
    .from(trustDrafts).innerJoin(trusts,eq(trustDrafts.trustId,trusts.id))
    .where(and(eq(trustDrafts.id,body.packageId),eq(trustDrafts.draftType,"skipper-jarva-review-package"),eq(trusts.userId,userId))).limit(1);
  if (!row) return NextResponse.json({error:"Package not found"},{status:404});
  const prior = await db.select({id:trustDrafts.id,payload:trustDrafts.payloadJson}).from(trustDrafts).where(and(eq(trustDrafts.trustId,row.trustId),eq(trustDrafts.draftType,"skipper-jarva-review-decision")));
  for (const entry of prior) {
    const existing = openPrivatePackage(entry.payload,userId,entry.id);
    if (existing.packageId !== body.packageId) continue;
    if (existing.decision === body.decision && existing.note === body.note.trim()) return NextResponse.json(existing,{headers:{"Cache-Control":"private, no-store"}});
    return NextResponse.json({error:"This package already has a review decision."},{status:409});
  }
  const decisionId = createHash("sha256").update(JSON.stringify(["review-decision-v2",userId,body.packageId])).digest("hex").slice(0,32).replace(/^(........)(....)(....)(....)(............)$/,"$1-$2-$3-$4-$5");
  const record = {decisionId,packageId:body.packageId,version:row.version,reviewerUserId:userId,decision:body.decision,note:body.note.trim(),reviewedAt:new Date().toISOString(),draftOnly:true};
  await db.insert(trustDrafts).values({id:decisionId,trustId:row.trustId,draftType:"skipper-jarva-review-decision",schemaVersion:1,version:row.version,payloadJson:sealPrivatePackage(record,userId,decisionId)}).onDuplicateKeyUpdate({set:{id:decisionId}});
  const [saved] = await db.select({id:trustDrafts.id,payload:trustDrafts.payloadJson}).from(trustDrafts).where(eq(trustDrafts.id,decisionId)).limit(1);
  if (!saved) return NextResponse.json({error:"Decision unavailable"},{status:503});
  const existing = openPrivatePackage(saved.payload,userId,decisionId);
  if (existing.decision !== body.decision || existing.note !== body.note.trim()) return NextResponse.json({error:"This package already has a review decision. Generate a new package for further review."},{status:409});
  return NextResponse.json(existing,{headers:{"Cache-Control":"private, no-store"}});
}
