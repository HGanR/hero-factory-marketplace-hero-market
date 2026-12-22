import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getExecutiveAdminUserId } from "@/lib/admin/get-executive-admin-user-id";
import { readSkipperRequestJson, SkipperRequestBodyError } from "@/lib/marketplace/skipper-request-body";
import { entrepreneurProgressEnabled, reviewMemberEntrepreneurProgress } from "@/lib/executive-agent/skipper-entrepreneur-progress-store";
import { RoadmapProgressError } from "@/lib/executive-agent/skipper-entrepreneur-progress";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const common = { memberId: z.number().int().positive().max(2147483647), revision: z.number().int().nonnegative().max(4294967294) };
const incomingId = z.string().regex(/^[a-f0-9]{64}$/);
const focus = z.enum(["creative","service_business","digital_product","virtual_experience","undecided"]);
const schema = z.discriminatedUnion("action", [
  z.object({...common, action: z.literal("enroll"), incomingId, focus, memberConfirmed: z.literal(true)}).strict(),
  z.object({...common, action: z.literal("answer"), incomingId, stage: z.enum(["vision","resources","offer","validation","foundation","build","launch","scale"]), summary: z.string().trim().min(1).max(1200), focus: focus.optional(), reviewed: z.literal(true)}).strict(),
  z.object({...common, revision: common.revision.optional(), action: z.literal("preview")}).strict(),
  z.object({...common, action: z.literal("pause")}).strict(),
  z.object({...common, action: z.literal("decline")}).strict(),
  z.object({...common, action: z.literal("delete")}).strict(),
]);
function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
export async function POST(req: NextRequest) {
  try {
    if (req.headers.get("origin") !== req.nextUrl.origin) return reply({code:"ORIGIN_REJECTED"},403);
    const adminId = await getExecutiveAdminUserId(req);
    if (adminId == null) return reply({code:"UNAUTHORIZED"},401);
    if (!entrepreneurProgressEnabled()) return reply({code:"DISABLED"},503);
    if ((req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase() !== "application/json") return reply({code:"UNSUPPORTED_CONTENT_TYPE"},415);
    const parsed = schema.safeParse(await readSkipperRequestJson(req,8192));
    if (!parsed.success) return reply({code:"INVALID_PROGRESS"},400);
    return reply(await reviewMemberEntrepreneurProgress(adminId, parsed.data, req.signal));
  } catch (error) {
    if (error instanceof SkipperRequestBodyError) return reply({code:error.code},error.httpStatus);
    if (error instanceof RoadmapProgressError) return reply({code:error.code},error.code === "UNAUTHORIZED" ? 403 : error.code === "ISOLATION_REQUIRED" || error.code === "DISABLED" ? 503 : 409);
    return reply({code:"PROGRESS_UNAVAILABLE"},503);
  }
}
