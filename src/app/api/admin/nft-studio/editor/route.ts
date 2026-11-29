import { NextRequest } from "next/server";
import { resolveNpcAdminSession } from "@/lib/admin/require-npc-admin";
import { forgeSource } from "@/lib/nft-studio/forge-source";
export const dynamic = "force-dynamic";
export const runtime = "edge";
export async function GET(request: NextRequest) {
  const headers = {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
  if (!await resolveNpcAdminSession(request)) return new Response("Unauthorized",{status:401,headers});
  return new Response(forgeSource,{headers:{...headers,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"sandbox allow-scripts allow-downloads; default-src 'none'; script-src 'unsafe-inline' https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data: blob:; media-src data: blob:; worker-src blob:; connect-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'","Referrer-Policy":"no-referrer"}});
}
