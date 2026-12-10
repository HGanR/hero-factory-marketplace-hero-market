import { NextRequest, NextResponse } from "next/server";
import { getExecutiveAdminUserId } from "@/lib/admin/get-executive-admin-user-id";
import { getAuthedUserId } from "@/lib/api/auth";
import { extractJarvaIntakeFromChat } from "@/lib/jarva/jarva-intake-from-chat";
import { z } from "zod";
export async function POST(req: NextRequest) {
  const uid = await getAuthedUserId();
  if (!uid || await getExecutiveAdminUserId(req) !== uid)
    return NextResponse.json({error:"Forbidden"},{status:403});
  const parsed = z.object({message:z.string().trim().min(1).max(12000)}).safeParse(await req.json().catch(()=>null));
  if (!parsed.success) return NextResponse.json({error:"Invalid intake message"},{status:400});
  const result = await extractJarvaIntakeFromChat({message:parsed.data.message,enableLlmFallback:false});
  return NextResponse.json(result,{headers:{"Cache-Control":"no-store"}});
}
