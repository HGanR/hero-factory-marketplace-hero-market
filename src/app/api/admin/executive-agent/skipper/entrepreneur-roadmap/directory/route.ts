import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getExecutiveAdminUserId } from "@/lib/admin/get-executive-admin-user-id";
import { readSkipperRequestJson, SkipperRequestBodyError } from "@/lib/marketplace/skipper-request-body";
import { readEntrepreneurDirectory } from "@/lib/executive-agent/skipper-entrepreneur-directory";
import { RoadmapProgressError } from "@/lib/executive-agent/skipper-entrepreneur-progress";
import { entrepreneurProgressEnabled } from "@/lib/executive-agent/skipper-entrepreneur-progress-store";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const schema = z.object({memberId: z.number().int().positive().max(2147483647).nullable()}).strict();
function reply(body: object, status = 200) {
  return NextResponse.json(body, {status, headers: {"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
}
export async function POST(req: NextRequest) {
  try {
    if (req.headers.get("origin") !== req.nextUrl.origin) return reply({code:"ORIGIN_REJECTED"},403);
    const adminId = await getExecutiveAdminUserId(req);
    if (adminId == null) return reply({code:"UNAUTHORIZED"},401);
    if (!entrepreneurProgressEnabled()) return reply({code:"DISABLED"},503);
    if ((req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase() !== "application/json") return reply({code:"UNSUPPORTED_CONTENT_TYPE"},415);
    const parsed = schema.safeParse(await readSkipperRequestJson(req,1024));
    if (!parsed.success) return reply({code:"INVALID_PROGRESS"},400);
    return reply(await readEntrepreneurDirectory(adminId, parsed.data.memberId, req.signal));
  } catch (error) {
    if (error instanceof SkipperRequestBodyError) return reply({code:error.code},error.httpStatus);
    if (error instanceof RoadmapProgressError) return reply({code:error.code},error.code === "UNAUTHORIZED" ? 403 : 503);
    return reply({code:"DIRECTORY_UNAVAILABLE"},503);
  }
}
