import { NextRequest, NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { resolveNpcAdminSession } from "@/lib/admin/require-npc-admin";
export const runtime = "nodejs";
export async function POST(request: NextRequest) {
 try {
  const body = await request.json() as HandleUploadBody;
  const result = await handleUpload({
   body, request,
   onBeforeGenerateToken: async (pathname) => {
    if (!await resolveNpcAdminSession(request)) throw new Error("Unauthorized");
    if (request.headers.get("origin") !== request.nextUrl.origin) throw new Error("Invalid origin");
    if (!/^reality-media\/drafts\/[0-9a-f-]{36}\.(mp4|gif)$/.test(pathname)) throw new Error("Invalid media path");
    return { allowedContentTypes: [pathname.endsWith(".mp4") ? "video/mp4" : "image/gif"], maximumSizeInBytes: 100 * 1024 * 1024, addRandomSuffix: true };
   },
   onUploadCompleted: async () => { /* Drafts are not published automatically. */ },
  });
  return NextResponse.json(result);
 } catch { return NextResponse.json({error:"Media upload authorization failed"}, {status:400}); }
}
